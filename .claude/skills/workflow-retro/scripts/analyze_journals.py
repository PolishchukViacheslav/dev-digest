#!/usr/bin/env python3
"""Per-agent usage report for one Claude Code session, read from its journals on disk.

Used by the workflow-retro skill in `deep` mode. Read-only, python3 stdlib only.
It never prints message text, prompts, tool inputs or tool output: only counts, token
numbers, timestamps, tool names, agent types, the short Agent-call descriptions and
the paths of files that agents read.

Journal layout (Claude Code 2.1.x):
  <projects>/<slug>/<session>.jsonl                       main session transcript
  <projects>/<slug>/<session>/subagents/agent-<id>.jsonl  one file per subagent, flat for every depth
  <projects>/<slug>/<session>/subagents/agent-<id>.meta.json
      {agentType, description, toolUseId, spawnDepth, ...}
  <projects> = $CLAUDE_CONFIG_DIR/projects or ~/.claude/projects
  <slug>     = the project's absolute path with every non-alphanumeric character replaced by "-"

Record facts this script relies on:
  - type "assistant" records carry message.{id, model, usage, content}. Claude Code writes ONE record
    per content block, and every record of the same message.id repeats the same usage, so usage is
    counted once per message.id (summing per record overcounts 2-5x).
  - type "api-request-blob" records echo earlier messages, tool_use blocks included; they are skipped.
  - usage: input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens and
    cache_creation.{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens}.
  - a "cost-state" record in the main file holds Claude Code's own running cost (totalCostUSD).
  - meta.json toolUseId is the id of the Agent tool_use block that launched the agent; the journal
    holding that block is the parent.

Usage:
  analyze_journals.py [--session <uuid|uuid-prefix|path>] [--project-dir <dir>] [--json]
                      [--prices <prices.json>] [--top N] [--idle-gap SECONDS] [--list]

  --session      default: the newest *.jsonl in the project dir (usually the running session)
  --project-dir  default: derived from the current working directory
  --prices       JSON {"<model substring>": {"input": $/MTok, "output": $/MTok, "cache_read": $/MTok,
                 "cache_write_5m": $/MTok, "cache_write_1h": $/MTok}}. No prices are built in:
                 check current rates (the claude-api skill) and pass them.
  --list         list the project's sessions (newest first) and exit
"""

import argparse
import glob
import json
import os
import re
import shlex
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

READ_COMMANDS = {"cat", "head", "tail", "sed", "nl", "less", "bat"}
SEGMENT_SPLIT = re.compile(r"&&|\|\||[;|\n]")
UNSAFE_TOKEN = re.compile(r"[$*?{}<>`'\"=]")


# ---------------------------------------------------------------- locating journals

def projects_root():
    base = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")
    return os.path.join(base, "projects")


def slug_for(path):
    return re.sub(r"[^A-Za-z0-9]", "-", os.path.abspath(path))


def default_project_dir():
    root = projects_root()
    cur = os.getcwd()
    while True:
        cand = os.path.join(root, slug_for(cur))
        if os.path.isdir(cand):
            return cand
        parent = os.path.dirname(cur)
        if parent == cur:
            return None
        cur = parent


def list_sessions(project_dir):
    out = []
    for f in glob.glob(os.path.join(project_dir, "*.jsonl")):
        sid = os.path.basename(f)[: -len(".jsonl")]
        sub = os.path.join(project_dir, sid, "subagents")
        n_sub = len(glob.glob(os.path.join(sub, "**", "*.jsonl"), recursive=True))
        out.append((os.path.getmtime(f), sid, os.path.getsize(f), n_sub))
    out.sort(reverse=True)
    return out


def resolve_session(arg, project_dir):
    """Return (session_id, main_jsonl_path_or_None, session_dir_or_None)."""
    if arg and (os.sep in arg or arg.endswith(".jsonl")):
        p = os.path.abspath(os.path.expanduser(arg))
        if os.path.isdir(p):
            sid = os.path.basename(p.rstrip(os.sep))
            main = p.rstrip(os.sep) + ".jsonl"
            return sid, (main if os.path.isfile(main) else None), p
        if os.path.isfile(p):
            sid = os.path.basename(p)[: -len(".jsonl")]
            d = p[: -len(".jsonl")]
            return sid, p, (d if os.path.isdir(d) else None)
        raise SystemExit(f"session path not found: {p}")
    if not project_dir:
        raise SystemExit("no Claude Code project dir for this cwd; pass --project-dir")
    if not arg:
        sessions = list_sessions(project_dir)
        if not sessions:
            raise SystemExit(f"no sessions in {project_dir}")
        sid = sessions[0][1]
    else:
        ids = [os.path.basename(f)[: -len(".jsonl")] for f in glob.glob(os.path.join(project_dir, "*.jsonl"))]
        ids += [d for d in os.listdir(project_dir) if os.path.isdir(os.path.join(project_dir, d))]
        matches = sorted({i for i in ids if i.startswith(arg)})
        if not matches:
            raise SystemExit(f"no session matching '{arg}' in {project_dir}")
        if len(matches) > 1:
            raise SystemExit(f"session prefix '{arg}' is ambiguous: {', '.join(matches[:5])}")
        sid = matches[0]
    main = os.path.join(project_dir, sid + ".jsonl")
    d = os.path.join(project_dir, sid)
    return sid, (main if os.path.isfile(main) else None), (d if os.path.isdir(d) else None)


# ---------------------------------------------------------------- parsing

def parse_ts(value):
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def new_agent(key, kind, meta=None):
    meta = meta or {}
    return {
        "key": key,
        "kind": kind,  # main | subagent
        "type": meta.get("agentType") or ("main" if kind == "main" else "unknown"),
        "description": (meta.get("description") or "")[:60],
        "depth": meta.get("spawnDepth", 0 if kind == "main" else 1),
        "spawned_by_tool_use": meta.get("toolUseId"),
        "parent": None,
        "messages": {},  # message id -> (model, usage)
        "tool_ids": set(),
        "tools": Counter(),
        "tool_errors": 0,
        "timestamps": [],
        "reads": Counter(),  # path -> count
        "spawns": {},  # Agent tool_use id -> start timestamp
        "cwd": None,
    }


def read_targets_from_bash(command, cwd):
    """Best-effort: file paths read with cat/head/tail/sed/nl in a Bash command. Never returns text."""
    paths = []
    base = cwd
    for segment in SEGMENT_SPLIT.split(command):
        segment = segment.strip()
        if not segment or "<<" in segment or ">" in segment:
            continue
        try:
            argv = shlex.split(segment, posix=True)
        except ValueError:
            continue
        if not argv:
            continue
        cmd = os.path.basename(argv[0])
        if cmd == "cd" and len(argv) > 1 and not UNSAFE_TOKEN.search(argv[1]):
            target = os.path.expanduser(argv[1])
            base = target if os.path.isabs(target) else os.path.join(base or "", target)
            continue
        if cmd not in READ_COMMANDS:
            continue
        args = argv[1:]
        script_skipped = cmd != "sed"
        skip_next = False
        for a in args:
            if skip_next:
                skip_next = False
                continue
            if a.startswith("-"):
                if cmd == "sed" and a == "-e":
                    script_skipped = True
                    skip_next = True
                elif cmd in ("head", "tail") and a in ("-n", "-c"):
                    skip_next = True
                continue
            if not script_skipped:
                script_skipped = True
                continue
            if UNSAFE_TOKEN.search(a) or a.isdigit() or a.startswith("/dev/"):
                continue
            if "/" not in a and "." not in a:
                continue
            p = os.path.expanduser(a)
            if not os.path.isabs(p):
                if not base:
                    continue
                p = os.path.join(base, p)
            paths.append(os.path.normpath(p))
    return paths


def ingest(path, agents, default_key, kind, meta=None):
    """Stream one journal file into `agents` (dict key -> agent). Returns cost-state or None."""
    cost_state = None
    last_ts = None
    try:
        fh = open(path, "r", encoding="utf-8")
    except OSError:
        return None
    with fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            rtype = rec.get("type")
            ts = parse_ts(rec.get("timestamp"))
            if ts:
                last_ts = ts
            if rtype == "cost-state":
                cost_state = (rec, last_ts)  # a snapshot written when the session suspends, not a final total
                continue
            if rtype not in ("assistant", "user", "attachment", "system"):
                continue  # api-request*, titles, links, queue ops: no usage, and blobs echo old tool_use
            key = default_key
            if kind == "main" and rec.get("isSidechain") and rec.get("agentId"):
                key = rec["agentId"]  # very old layout: subagent records inline in the main file
            agent = agents.get(key)
            if agent is None:
                agent = agents[key] = new_agent(key, "subagent" if key != default_key else kind, meta)
            if ts:
                agent["timestamps"].append(ts)
            if rec.get("cwd") and not agent["cwd"]:
                agent["cwd"] = rec["cwd"]
            msg = rec.get("message")
            if not isinstance(msg, dict):
                continue
            content = msg.get("content")
            if rtype == "assistant":
                model = msg.get("model")
                usage = msg.get("usage")
                mid = msg.get("id") or rec.get("requestId") or rec.get("uuid")
                if isinstance(usage, dict) and model != "<synthetic>":
                    agent["messages"][mid] = (model, usage)
                if isinstance(content, list):
                    for block in content:
                        if not isinstance(block, dict) or block.get("type") != "tool_use":
                            continue
                        tid = block.get("id")
                        if tid in agent["tool_ids"]:
                            continue
                        agent["tool_ids"].add(tid)
                        name = block.get("name") or "?"
                        agent["tools"][name] += 1
                        inp = block.get("input") if isinstance(block.get("input"), dict) else {}
                        if name in ("Agent", "Task") and tid:
                            agent["spawns"][tid] = ts
                        elif name == "Read" and isinstance(inp.get("file_path"), str):
                            agent["reads"][os.path.normpath(inp["file_path"])] += 1
                        elif name == "Bash" and isinstance(inp.get("command"), str):
                            for p in read_targets_from_bash(inp["command"], rec.get("cwd")):
                                agent["reads"][p] += 1
            elif rtype == "user" and isinstance(content, list):
                for block in content:
                    if isinstance(block, dict) and block.get("type") == "tool_result" and block.get("is_error"):
                        agent["tool_errors"] += 1
    return cost_state


def load_meta(jsonl_path):
    try:
        with open(jsonl_path[: -len(".jsonl")] + ".meta.json", "r", encoding="utf-8") as fh:
            data = json.load(fh)
            return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


# ---------------------------------------------------------------- aggregation

def price_for(model, prices):
    if not prices or not model:
        return None
    best = None
    for sub, rate in prices.items():
        if sub in model and (best is None or len(sub) > len(best[0])):
            best = (sub, rate)
    return best[1] if best else None


def message_cost(model, usage, prices):
    rate = price_for(model, prices)
    if rate is None:
        return None
    cc = usage.get("cache_creation") or {}
    w5 = cc.get("ephemeral_5m_input_tokens")
    w1 = cc.get("ephemeral_1h_input_tokens")
    total_write = usage.get("cache_creation_input_tokens") or 0
    if w5 is None and w1 is None:
        w5, w1 = total_write, 0
    write5 = rate.get("cache_write_5m", rate.get("cache_write", 0))
    write1 = rate.get("cache_write_1h", write5)
    return (
        (usage.get("input_tokens") or 0) * rate.get("input", rate.get("in", 0))
        + (usage.get("output_tokens") or 0) * rate.get("output", rate.get("out", 0))
        + (usage.get("cache_read_input_tokens") or 0) * rate.get("cache_read", 0)
        + (w5 or 0) * write5
        + (w1 or 0) * write1
    ) / 1_000_000


def summarize(agent, prices, idle_gap):
    sums = Counter()
    models = Counter()
    cost = 0.0
    costed = False
    uncosted_models = set()
    for model, usage in agent["messages"].values():
        models[model] += 1
        sums["input"] += usage.get("input_tokens") or 0
        sums["output"] += usage.get("output_tokens") or 0
        sums["cache_read"] += usage.get("cache_read_input_tokens") or 0
        sums["cache_write"] += usage.get("cache_creation_input_tokens") or 0
        cc = usage.get("cache_creation") or {}
        sums["cache_write_1h"] += cc.get("ephemeral_1h_input_tokens") or 0
        c = message_cost(model, usage, prices) if prices else None
        if c is None:
            if prices:
                uncosted_models.add(model)
        else:
            cost += c
            costed = True
    ts = sorted(agent["timestamps"])
    first, last = (ts[0], ts[-1]) if ts else (None, None)
    active = 0.0
    for a, b in zip(ts, ts[1:]):
        gap = (b - a).total_seconds()
        if gap <= idle_gap:
            active += gap
    input_side = sums["input"] + sums["cache_read"] + sums["cache_write"]
    return {
        "key": agent["key"],
        "kind": agent["kind"],
        "type": agent["type"],
        "description": agent["description"],
        "depth": agent["depth"],
        "parent": agent["parent"],
        "models": [m for m, _ in models.most_common()],
        "turns": len(agent["messages"]),
        "tool_calls": sum(agent["tools"].values()),
        "tools": dict(agent["tools"].most_common()),
        "tool_errors": agent["tool_errors"],
        "input": sums["input"],
        "output": sums["output"],
        "cache_read": sums["cache_read"],
        "cache_write": sums["cache_write"],
        "cache_write_1h": sums["cache_write_1h"],
        "cache_hit": round(sums["cache_read"] / input_side, 3) if input_side else None,
        "first": first.isoformat() if first else None,
        "last": last.isoformat() if last else None,
        "duration_s": round((last - first).total_seconds(), 1) if first else None,
        "active_s": round(active, 1),
        "cost_usd": round(cost, 4) if costed else None,
        "uncosted_models": sorted(m for m in uncosted_models if m),
        "_first": first,
        "_last": last,
    }


def parallelism(rows):
    subs = [r for r in rows if r["kind"] == "subagent" and r["_first"] and r["_last"]]
    if not subs:
        return {"subagents": 0}
    subs.sort(key=lambda r: r["_first"])
    waves, cur, cur_end = [], [], None
    for r in subs:
        if cur and r["_first"] > cur_end:
            waves.append(cur)
            cur, cur_end = [], None
        cur.append(r)
        cur_end = r["_last"] if cur_end is None or r["_last"] > cur_end else cur_end
    waves.append(cur)
    union = sum((max(x["_last"] for x in w) - w[0]["_first"]).total_seconds() for w in waves)
    sum_span = sum((r["_last"] - r["_first"]).total_seconds() for r in subs)
    events = sorted([(r["_first"], 1) for r in subs] + [(r["_last"], -1) for r in subs], key=lambda e: (e[0], e[1]))
    level = peak = 0
    for _, d in events:
        level += d
        peak = max(peak, level)
    window = (max(r["_last"] for r in subs) - subs[0]["_first"]).total_seconds()
    return {
        "subagents": len(subs),
        "window_s": round(window, 1),
        "busy_union_s": round(union, 1),
        "sum_span_s": round(sum_span, 1),
        "factor": round(sum_span / union, 2) if union else None,
        "max_concurrency": peak,
        "waves": [
            {
                "start": w[0]["_first"].isoformat(),
                "end": max(x["_last"] for x in w).isoformat(),
                "agents": [x["key"] for x in w],
            }
            for w in waves
        ],
    }


def duplicated_reads(agents, root, top):
    by_path = defaultdict(Counter)
    for a in agents.values():
        for p, n in a["reads"].items():
            by_path[p][a["key"]] += n

    def rel(p):
        if root and (p == root or p.startswith(root.rstrip(os.sep) + os.sep)):
            return os.path.relpath(p, root)
        home = os.path.expanduser("~")
        return "~" + p[len(home):] if p.startswith(home + os.sep) else p

    shared = [
        {"path": rel(p), "agents": len(c), "reads": sum(c.values()), "by_agent": dict(c)}
        for p, c in by_path.items()
        if len(c) >= 2
    ]
    shared.sort(key=lambda x: (-x["agents"], -x["reads"], x["path"]))
    repeated = [
        {"path": rel(p), "agent": k, "reads": n}
        for p, c in by_path.items()
        for k, n in c.items()
        if n >= 3
    ]
    repeated.sort(key=lambda x: (-x["reads"], x["path"]))
    return shared[:top], repeated[:top]


# ---------------------------------------------------------------- output

def fmt_n(n):
    if n is None:
        return "-"
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}M"
    if n >= 10_000:
        return f"{n / 1000:.0f}k"
    if n >= 1000:
        return f"{n / 1000:.1f}k"
    return str(n)


def fmt_dur(s):
    if s is None:
        return "-"
    s = int(s)
    if s >= 3600:
        return f"{s // 3600}h{(s % 3600) // 60:02d}m"
    if s >= 60:
        return f"{s // 60}m{s % 60:02d}s"
    return f"{s}s"


def fmt_time(iso):
    if not iso:
        return "-"
    return datetime.fromisoformat(iso).astimezone().strftime("%H:%M:%S")


def short_model(models):
    if not models:
        return "-"
    m = models[0].replace("claude-", "")
    return m + (f"+{len(models) - 1}" if len(models) > 1 else "")


def label(r):
    if r["kind"] == "main":
        return "main"
    indent = "  " * max(0, (r["depth"] or 1) - 1)
    return f"{indent}{r['type']}:{r['key'][:7]}"


def print_report(report):
    s = report["session"]
    print(f"Session {s['id']}  ({s['main_journal'] or 'no main journal'})")
    print(
        f"  {fmt_time(s['first'])} -> {fmt_time(s['last'])} local, span {fmt_dur(s['span_s'])}; "
        f"{len(report['agents']) - 1} subagent(s), max depth {report['totals']['max_depth']}"
    )
    print()
    head = (
        f"{'agent':<30} {'model':<14} {'turns':>5} {'tools':>5} {'err':>3} {'in':>6} {'out':>6} "
        f"{'c-read':>7} {'c-write':>7} {'hit':>4} {'first':>8} {'last':>8} {'dur':>7} {'active':>7} {'cost':>8}"
    )
    print(head)
    print("-" * len(head))
    for r in report["agents"]:
        hit = f"{r['cache_hit'] * 100:.0f}%" if r["cache_hit"] is not None else "-"
        cost = f"${r['cost_usd']:.2f}" if r["cost_usd"] is not None else "n/a"
        print(
            f"{label(r)[:30]:<30} {short_model(r['models'])[:14]:<14} {r['turns']:>5} {r['tool_calls']:>5} "
            f"{r['tool_errors']:>3} {fmt_n(r['input']):>6} {fmt_n(r['output']):>6} {fmt_n(r['cache_read']):>7} "
            f"{fmt_n(r['cache_write']):>7} {hit:>4} {fmt_time(r['first']):>8} {fmt_time(r['last']):>8} "
            f"{fmt_dur(r['duration_s']):>7} {fmt_dur(r['active_s']):>7} {cost:>8}"
        )
    t = report["totals"]
    print("-" * len(head))
    hit = f"{t['cache_hit'] * 100:.0f}%" if t["cache_hit"] is not None else "-"
    cost = f"${t['cost_usd']:.2f}" if t["cost_usd"] is not None else "n/a"
    print(
        f"{'TOTAL':<30} {'':<14} {t['turns']:>5} {t['tool_calls']:>5} {t['tool_errors']:>3} {fmt_n(t['input']):>6} "
        f"{fmt_n(t['output']):>6} {fmt_n(t['cache_read']):>7} {fmt_n(t['cache_write']):>7} {hit:>4} "
        f"{'':>8} {'':>8} {fmt_dur(s['span_s']):>7} {'':>7} {cost:>8}"
    )
    print(
        f"  exact: in={t['input']:,} out={t['output']:,} cache_read={t['cache_read']:,} "
        f"cache_write={t['cache_write']:,} (1h: {t['cache_write_1h']:,}) tools={t['tool_calls']}"
    )
    rc = report["recorded_cost"]
    if rc:
        by = ", ".join(f"{m.replace('claude-', '')} ${c:.2f}" for m, c in rc["by_model"].items())
        print(f"  Claude Code cost-state as of {fmt_time(rc['as_of'])}, subagents included: ${rc['total_usd']:.2f} ({by})")
    if t["cost_usd"] is None:
        print("  estimate: n/a (pass --prices <file>)")

    print("\nTool calls by name")
    print(f"  {'all':<28} " + ", ".join(f"{k} {v}" for k, v in t["tools"].items()))
    for r in report["agents"]:
        if r["tools"]:
            print(f"  {label(r)[:28]:<28} " + ", ".join(f"{k} {v}" for k, v in r["tools"].items()))

    p = report["parallelism"]
    print("\nLaunch order and parallelism (subagents)")
    if not p.get("subagents"):
        print("  no subagents in this session")
    else:
        print(
            f"  window {fmt_dur(p['window_s'])}, busy {fmt_dur(p['busy_union_s'])}, sum of spans "
            f"{fmt_dur(p['sum_span_s'])}, parallelism x{p['factor']}, max concurrent {p['max_concurrency']}"
        )
        by_key = {r["key"]: r for r in report["agents"]}
        for i, w in enumerate(p["waves"], 1):
            names = ", ".join(
                f"{by_key[k]['type']}:{k[:7]}" + (f" \"{by_key[k]['description'][:28]}\"" if by_key[k]["description"] else "")
                for k in w["agents"]
            )
            kind = "parallel" if len(w["agents"]) > 1 else "single"
            print(f"  wave {i} {fmt_time(w['start'])}-{fmt_time(w['end'])} {kind}: {names}")

    print("\nFiles read by more than one agent (Read tool + cat/head/tail/sed in Bash)")
    if not report["duplicated_reads"]:
        print("  none")
    for d in report["duplicated_reads"]:
        print(f"  {d['agents']} agents, {d['reads']} reads  {d['path']}")
    if report["repeated_reads"]:
        print("Files one agent read 3+ times")
        for d in report["repeated_reads"]:
            print(f"  {d['reads']}x {d['agent'][:7]}  {d['path']}")
    for note in report["notes"]:
        print(f"note: {note}")


def main():
    ap = argparse.ArgumentParser(description="Per-agent usage report from Claude Code session journals.")
    ap.add_argument("--session", help="session uuid, uuid prefix, or path to <uuid>.jsonl / <uuid>/")
    ap.add_argument("--project-dir", help="Claude Code project journal dir (default: derived from cwd)")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    ap.add_argument("--prices", help="JSON price table, $ per million tokens, keyed by model substring")
    ap.add_argument("--top", type=int, default=10, help="rows in the duplicated-read lists (default 10)")
    ap.add_argument("--idle-gap", type=float, default=600, help="gaps longer than this (s) are idle, not active")
    ap.add_argument("--list", action="store_true", help="list sessions of the project and exit")
    args = ap.parse_args()

    project_dir = os.path.abspath(os.path.expanduser(args.project_dir)) if args.project_dir else default_project_dir()
    if args.list:
        if not project_dir:
            raise SystemExit("no Claude Code project dir for this cwd; pass --project-dir")
        for mtime, sid, size, n_sub in list_sessions(project_dir)[:30]:
            when = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M")
            print(f"{when}  {sid}  {size / 1e6:7.1f} MB  {n_sub:3d} subagent journal(s)")
        return 0

    prices = None
    if args.prices:
        with open(os.path.expanduser(args.prices), "r", encoding="utf-8") as fh:
            prices = json.load(fh)

    sid, main_path, session_dir = resolve_session(args.session, project_dir)
    agents = {}
    cost_state = None
    if main_path:
        cost_state = ingest(main_path, agents, "main", "main")
    if "main" not in agents:
        agents["main"] = new_agent("main", "main")
    sub_files = []
    if session_dir:
        sub_files = sorted(glob.glob(os.path.join(session_dir, "subagents", "**", "*.jsonl"), recursive=True))
    for f in sub_files:
        base = os.path.basename(f)[: -len(".jsonl")]
        key = base[len("agent-"):] if base.startswith("agent-") else base
        meta = load_meta(f)
        agents[key] = new_agent(key, "subagent", meta)
        ingest(f, agents, key, "subagent", meta)
    if not main_path and not sub_files:
        raise SystemExit(f"no journals for session {sid}")

    owner = {tid: a["key"] for a in agents.values() for tid in a["spawns"]}
    for a in agents.values():
        if a["kind"] == "subagent":
            a["parent"] = owner.get(a["spawned_by_tool_use"])

    root = agents["main"]["cwd"] or next((a["cwd"] for a in agents.values() if a["cwd"]), None)
    rows = [summarize(a, prices, args.idle_gap) for a in agents.values()]
    rows.sort(key=lambda r: (r["kind"] != "main", r["_first"] or datetime.max.replace(tzinfo=timezone.utc)))

    totals = Counter()
    tools = Counter()
    for r in rows:
        for k in ("turns", "tool_calls", "tool_errors", "input", "output", "cache_read", "cache_write", "cache_write_1h"):
            totals[k] += r[k]
        tools.update(r["tools"])
    input_side = totals["input"] + totals["cache_read"] + totals["cache_write"]
    costs = [r["cost_usd"] for r in rows if r["cost_usd"] is not None]
    all_ts = [x for r in rows for x in (r["_first"], r["_last"]) if x]
    first, last = (min(all_ts), max(all_ts)) if all_ts else (None, None)

    notes = []
    uncosted = sorted({m for r in rows for m in r["uncosted_models"]})
    if prices and uncosted:
        notes.append("no price for model(s) " + ", ".join(uncosted) + "; their tokens are not in the estimate")
    if any(r["kind"] == "subagent" and not r["parent"] and r["depth"] and r["depth"] > 1 for r in rows):
        notes.append("some nested agents have no resolvable parent journal")
    notes.append("'dur' = first to last record; 'active' drops gaps over --idle-gap (a resumed agent keeps its idle time in 'dur')")

    rc = None
    if cost_state and isinstance(cost_state[0].get("totalCostUSD"), (int, float)):
        rec, as_of = cost_state
        mu = rec.get("modelUsage") or {}
        rc = {
            "total_usd": round(rec["totalCostUSD"], 4),
            "by_model": {m: round(v.get("costUSD") or 0, 4) for m, v in mu.items() if isinstance(v, dict)},
            "as_of": as_of.isoformat() if as_of else None,
            "complete": bool(as_of and last and as_of >= last),
        }
        if not rc["complete"]:
            notes.append("Claude Code cost-state is a snapshot from " + fmt_time(rc["as_of"]) + "; later work is not in it")

    shared, repeated = duplicated_reads(agents, root, args.top)
    report = {
        "session": {
            "id": sid,
            "main_journal": main_path,
            "subagent_journals": len(sub_files),
            "first": first.isoformat() if first else None,
            "last": last.isoformat() if last else None,
            "span_s": round((last - first).total_seconds(), 1) if first else None,
        },
        "agents": [{k: v for k, v in r.items() if not k.startswith("_") and k != "uncosted_models"} for r in rows],
        "totals": {
            **{k: totals[k] for k in ("turns", "tool_calls", "tool_errors", "input", "output", "cache_read", "cache_write", "cache_write_1h")},
            "cache_hit": round(totals["cache_read"] / input_side, 3) if input_side else None,
            "tools": dict(tools.most_common()),
            "agents": len(rows),
            "subagents": len(rows) - 1,
            "nested_subagents": sum(1 for r in rows if r["kind"] == "subagent" and (r["depth"] or 1) > 1),
            "max_depth": max((r["depth"] or 0) for r in rows),
            "cost_usd": round(sum(costs), 4) if costs else None,
        },
        "recorded_cost": rc,
        "parallelism": parallelism(rows),
        "duplicated_reads": shared,
        "repeated_reads": repeated,
        "notes": notes,
    }
    if args.json:
        json.dump(report, sys.stdout, indent=2)
        print()
    else:
        print_report(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
