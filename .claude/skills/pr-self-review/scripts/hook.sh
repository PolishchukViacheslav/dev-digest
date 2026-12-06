#!/usr/bin/env bash
# pr-self-review gate for git hooks (.githooks/pre-commit) or the terminal:
#   hook.sh [--staged | --branch]      (default --staged)
# collect → cached verdict? → dependency-cruiser (fail fast, no tokens spent) → headless Claude review → gate.mjs.
# Exit 0 = pass, 1 = blocked. Tooling problems never block unless PR_SELF_REVIEW_STRICT=1.
# Env: PR_SELF_REVIEW_MODE=block|warn · PR_SELF_REVIEW_STRICT=1 · PR_SELF_REVIEW_LLM=off ·
#      PR_SELF_REVIEW_BUDGET_USD (3) · PR_SELF_REVIEW_MODEL · PR_SELF_REVIEW_TIMEOUT (900 s)
set -u

# A review never commits, but Claude running `git commit` inside a review session must not recurse.
[ -n "${PR_SELF_REVIEW_ACTIVE:-}" ] && exit 0
export PR_SELF_REVIEW_ACTIVE=1

scripts="$(cd "$(dirname "$0")" && pwd)"
skill="$(dirname "$scripts")"
say() { printf 'pr-self-review: %s\n' "$*" >&2; }
tooling_failed() {
  if [ "${PR_SELF_REVIEW_STRICT:-}" = 1 ]; then say "$1 — blocking (PR_SELF_REVIEW_STRICT=1)"; exit 1; fi
  say "$1 — skipped (set PR_SELF_REVIEW_STRICT=1 to block instead)"; exit 0
}
gate_exit() { # map gate.mjs exit codes: 0 pass, 1 blocked, anything else = tooling error
  case "$1" in 0|1) exit "$1" ;; *) tooling_failed "gate.mjs failed (exit $1)" ;; esac
}

command -v node >/dev/null 2>&1 || tooling_failed "node not found"
mode="--staged"
for a in "$@"; do case "$a" in --staged|--branch) mode="$a" ;; esac; done

vars="$(node "$scripts/collect.mjs" "$mode" --shell)" || tooling_failed "collect.mjs failed"
eval "$vars"
if [ "$PRSR_IN_SCOPE" != 1 ]; then say "no client/src or server/src changes to review"; exit 0; fi
if [ "$PRSR_CACHED" = 1 ]; then node "$scripts/gate.mjs" --report "$PRSR_DIR"; gate_exit $?; fi

# 1. dependency-cruiser: deterministic and ~0.5 s, so a layer break blocks before any tokens are spent.
node "$scripts/depcruise.mjs" --manifest "$PRSR_MANIFEST" || tooling_failed "depcruise.mjs failed"
node "$scripts/gate.mjs" --manifest "$PRSR_MANIFEST" --stage deterministic
rc=$?
[ "$rc" -eq 0 ] || gate_exit "$rc"

# 2. LLM review through headless Claude Code.
final() { node "$scripts/gate.mjs" --manifest "$PRSR_MANIFEST" "$@"; gate_exit $?; }
[ "${PR_SELF_REVIEW_LLM:-on}" = off ] && final --llm-status "skipped:PR_SELF_REVIEW_LLM=off"
command -v claude >/dev/null 2>&1 || final --llm-status "failed:claude CLI not found"

# run_claude <out> <err> <prompt> [claude args…] — one headless session with a watchdog; sets $crc.
run_claude() {
  local out="$1" err="$2" pid watchdog
  shift 2
  rm -f "$out" "$err"
  # A fresh session even when the hook fires inside Claude Code: drop the parent session's variables.
  env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_SESSION_ID -u CLAUDE_CODE_CHILD_SESSION \
    -u CLAUDE_CODE_SESSION_ATTENDED -u CLAUDE_CODE_MESSAGING_SOCKET -u CLAUDE_CODE_MESSAGING_TOKEN \
    -u CLAUDE_CODE_AGENT -u CLAUDE_CODE_EXECPATH -u CLAUDE_CODE_HOST_SHORT_TEMP_DIRS -u CLAUDE_PID \
    -u CLAUDE_JOB_DIR -u CLAUDE_EFFORT \
    claude -p "$@" \
      --output-format json \
      --max-budget-usd "${PR_SELF_REVIEW_BUDGET_USD:-3}" \
      --no-session-persistence \
      --disallowedTools Edit Write NotebookEdit WebFetch WebSearch \
      </dev/null >"$out" 2>"$err" &
  pid=$!
  ( sleep "${PR_SELF_REVIEW_TIMEOUT:-900}"; kill "$pid" 2>/dev/null ) 2>/dev/null &
  watchdog=$!
  wait "$pid"
  crc=$?
  pkill -P "$watchdog" 2>/dev/null
  kill "$watchdog" 2>/dev/null
  wait "$watchdog" 2>/dev/null
  return 0
}
why_failed() { # why_failed <err file>
  if [ "$crc" -eq 143 ]; then echo "timed out after ${PR_SELF_REVIEW_TIMEOUT:-900}s"; else echo "claude exited $crc: $(head -c 300 "$1" | tr '\n' ' ')"; fi
}

# 2a. Reviewers: the skill launches one agent per chunk and returns their findings (schema-checked).
out="$PRSR_DIR/claude.json"
say "reviewing $PRSR_CHUNKS chunk(s) with Claude; this usually takes a few minutes (Ctrl-C aborts the commit)"
run_claude "$out" "$PRSR_DIR/claude.stderr" "/pr-self-review --manifest $PRSR_MANIFEST" \
  --json-schema "$(cat "$skill/references/findings.schema.json")" \
  ${PR_SELF_REVIEW_MODEL:+--model "$PR_SELF_REVIEW_MODEL"} \
  --allowedTools Read Grep Glob Agent "Bash(node $scripts/*)"
[ -s "$out" ] || final --llm-status "failed:$(why_failed "$PRSR_DIR/claude.stderr")"

# 2b. Verifier: its own session, so no CRITICAL can block without an adversarial check.
crit="$(node "$scripts/gate.mjs" --criticals --llm-claude-json "$out")" || crit="[]"
[ "$(printf '%s' "$crit" | tr -d '[:space:]')" = "[]" ] && final --llm-claude-json "$out"
vout="$PRSR_DIR/verifier.json"
say "verifying CRITICAL finding(s) with pr-review-verifier"
run_claude "$vout" "$PRSR_DIR/verifier.stderr" "Verify these CRITICAL findings from pr-self-review.
Manifest (files[].added holds the added line ranges per file): $PRSR_MANIFEST
Severity map: $skill/references/severity-map.md
Findings (index = position in this list):
$crit
Return one verdict per finding, in input order." \
  --agent pr-review-verifier \
  --json-schema "$(cat "$skill/references/verdicts.schema.json")" \
  --allowedTools Read Grep Glob
final --llm-claude-json "$out" --verdicts "$vout"
