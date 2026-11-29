// Pure helpers for pr-self-review (Node >= 22, no dependencies, no I/O).
// collect.mjs / depcruise.mjs / gate.mjs are thin CLIs around these; lib.test.mjs covers them.
import { createHash } from 'node:crypto';

/** Skills the gate runs, and the reviewer agent (.claude/agents/<agent>.md) that applies each one. */
export const SKILLS = {
  'react-frontend-architecture': { agent: 'pr-review-frontend-arch' },
  'react-best-practices': { agent: 'pr-review-react' },
  'next-best-practices': { agent: 'pr-review-next' },
  'onion-architecture': { agent: 'pr-review-onion' },
};

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'];

/** A reviewer agent gets at most this many diff lines; bigger skill diffs are split into chunks. */
export const CHUNK_LINE_LIMIT = 1500;

/** Files whose content changes what a review means; part of the cache key. Missing files hash as empty. */
export const FINGERPRINT_FILES = [
  '.claude/skills/react-frontend-architecture/SKILL.md',
  '.claude/skills/react-best-practices/SKILL.md',
  '.claude/skills/next-best-practices/SKILL.md',
  '.claude/skills/onion-architecture/SKILL.md',
  '.claude/skills/pr-self-review/SKILL.md',
  '.claude/skills/pr-self-review/references/severity-map.md',
  '.claude/skills/pr-self-review/references/findings.schema.json',
  '.claude/skills/pr-self-review/references/verdicts.schema.json',
  '.claude/skills/pr-self-review/scripts/lib.mjs',
  '.claude/agents/pr-review-frontend-arch.md',
  '.claude/agents/pr-review-react.md',
  '.claude/agents/pr-review-next.md',
  '.claude/agents/pr-review-onion.md',
  '.claude/agents/pr-review-verifier.md',
  'server/.dependency-cruiser.cjs',
  'server/.dependency-cruiser-known-violations.json',
];

export const sha256 = (...parts) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(String(p ?? '')).update('\0');
  return h.digest('hex');
};

// ---------------------------------------------------------------- diff parsing

function unquotePath(p) {
  let s = p.replace(/\t$/, '');
  if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).replace(/\\(["\\])/g, '$1');
  return s;
}
const stripAB = (p) => unquotePath(p).replace(/^[ab]\//, '');

function addLine(file, n) {
  const last = file.added.at(-1);
  if (last && last[1] === n - 1) last[1] = n;
  else file.added.push([n, n]);
}

/**
 * Parses `git diff` output (also `git diff --no-index /dev/null <file>`).
 * Returns one entry per file: path, oldPath, status (A|M|D|R), binary, added ranges of NEW-file line
 * numbers ([[from, to], …]), addedCount, deletedCount and raw (that file's own diff text).
 */
export function parseUnifiedDiff(text) {
  const files = [];
  let cur = null;
  let inHunk = false;
  let newLine = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      cur = { path: null, oldPath: null, status: 'M', binary: false, added: [], addedCount: 0, deletedCount: 0, raw: [line] };
      files.push(cur);
      inHunk = false;
      const m = line.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/);
      if (m) [cur.oldPath, cur.path] = [m[1], m[2]];
      continue;
    }
    if (!cur) continue;
    cur.raw.push(line);
    if (line.startsWith('@@')) {
      const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        newLine = Number(m[1]);
        inHunk = true;
      }
      continue;
    }
    if (inHunk) {
      if (line.startsWith('+')) {
        addLine(cur, newLine);
        cur.addedCount++;
        newLine++;
      } else if (line.startsWith('-')) cur.deletedCount++;
      else if (line.startsWith(' ')) newLine++;
      continue; // "\ No newline at end of file" and the trailing empty line
    }
    if (line.startsWith('new file mode')) cur.status = 'A';
    else if (line.startsWith('deleted file mode')) cur.status = 'D';
    else if (line.startsWith('rename from ')) [cur.oldPath, cur.status] = [unquotePath(line.slice(12)), 'R'];
    else if (line.startsWith('rename to ')) cur.path = unquotePath(line.slice(10));
    else if (line.startsWith('Binary files ') || line === 'GIT binary patch') cur.binary = true;
    else if (line.startsWith('--- ') && line !== '--- /dev/null') cur.oldPath = stripAB(line.slice(4));
    else if (line.startsWith('+++ ')) {
      if (line === '+++ /dev/null') cur.status = 'D';
      else cur.path = stripAB(line.slice(4));
    }
  }
  for (const f of files) {
    f.path ??= f.oldPath;
    f.raw = `${f.raw.join('\n').replace(/\n+$/, '')}\n`;
  }
  return files;
}

export const isAddedLine = (file, line) => file.added.some(([a, b]) => line >= a && line <= b);

/**
 * Reviewer-facing view of one file's diff: every hunk line gets its NEW-file line number in a left column
 * ("   12 + code", "   13   code", "      - removed"), so agents cite lines without counting.
 */
export function annotateDiff(raw) {
  const out = [];
  let n = 0;
  let inHunk = false;
  for (const line of raw.replace(/\n$/, '').split('\n')) {
    const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (m) {
      n = Number(m[1]);
      inHunk = true;
      out.push(line);
    } else if (line.startsWith('diff --git ')) {
      inHunk = false;
      out.push(line);
    } else if (!inHunk) out.push(line);
    else if (line.startsWith('+')) out.push(`${String(n++).padStart(5)} + ${line.slice(1)}`);
    else if (line.startsWith(' ')) out.push(`${String(n++).padStart(5)}   ${line.slice(1)}`);
    else if (line.startsWith('-')) out.push(`      - ${line.slice(1)}`);
    else out.push(line);
  }
  return `${out.join('\n')}\n`;
}

export const formatRanges = (ranges) => ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');

// ---------------------------------------------------------------- routing

const NEXT_MARKERS =
  /^\s*['"]use (?:client|server)['"]|\bfrom\s+['"]next(?:\/[^'"]*)?['"]|\bimport\s+['"](?:server-only|client-only)['"]|\bfrom\s+['"]server-only['"]/m;

/**
 * Which skills review this repo-relative path. `readContent` is called lazily (only for client files
 * outside src/app) to spot Next.js markers: 'use client' / 'use server', next/* or server-only imports.
 */
export function routeFile(path, readContent = () => '') {
  if (path.endsWith('.d.ts')) return [];
  if (/^client\/src\/.+\.(ts|tsx)$/.test(path)) {
    if (path.startsWith('client/src/vendor/shared/')) return []; // manual copy of server contracts
    const skills = ['react-frontend-architecture'];
    const base = path.split('/').at(-1);
    if (path.endsWith('.tsx') || /^use[A-Z0-9]/.test(base) || path.startsWith('client/src/lib/hooks/')) {
      skills.push('react-best-practices');
    }
    if (path.startsWith('client/src/app/') || NEXT_MARKERS.test(readContent() ?? '')) skills.push('next-best-practices');
    return skills;
  }
  if (/^client\/(next\.config\.[cm]?[jt]s|middleware\.ts)$/.test(path)) return ['next-best-practices'];
  if (/^server\/src\/.+\.ts$/.test(path) && !path.startsWith('server/src/db/migrations/')) return ['onion-architecture'];
  return [];
}

/** Groups routed files per skill into chunks of at most `limit` diff lines (one reviewer agent each). */
export function buildChunks(files, limit = CHUNK_LINE_LIMIT) {
  const chunks = [];
  for (const [skill, { agent }] of Object.entries(SKILLS)) {
    let cur = null;
    for (const f of files.filter((x) => x.skills.includes(skill))) {
      const weight = f.raw.split('\n').length;
      if (!cur || (cur.files.length > 0 && cur.lines + weight > limit)) {
        cur = { skill, agent, files: [], lines: 0 };
        chunks.push(cur);
      }
      cur.files.push(f.path);
      cur.lines += weight;
    }
  }
  const total = {};
  for (const c of chunks) total[c.skill] = (total[c.skill] ?? 0) + 1;
  const seen = {};
  for (const c of chunks) {
    seen[c.skill] = (seen[c.skill] ?? 0) + 1;
    c.id = total[c.skill] > 1 ? `${c.skill}-${seen[c.skill]}` : c.skill;
  }
  return chunks;
}

// ---------------------------------------------------------------- dependency-cruiser

/** 1-based line of the import/require whose specifier is `specifier`, or null. */
export function findImportLine(lines, specifier) {
  if (!specifier) return null;
  const esc = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`['"\`]${esc}['"\`]`);
  const i = lines.findIndex((l) => re.test(l));
  return i >= 0 ? i + 1 : null;
}

/**
 * Maps `depcruise --output-type json` to findings. Keeps only violations from `changedPaths`
 * (repo-relative server/src/… paths) and skips baseline edges, which --ignore-known reports with
 * severity "ignore". `readLines(path)` returns the file's lines or null; `comments` maps rule name → how to fix.
 */
export function mapDepcruiseViolations(json, changedPaths, readLines, comments = {}) {
  const sevMap = { error: 'CRITICAL', warn: 'WARNING', info: 'SUGGESTION' };
  const out = [];
  for (const v of json?.summary?.violations ?? []) {
    const severity = sevMap[v.rule?.severity];
    if (!severity) continue;
    const file = `server/${v.from}`;
    if (!changedPaths.includes(file)) continue;
    const name = v.rule?.name ?? 'depcruise';
    const lines = readLines(file);
    const line = lines ? findImportLine(lines, v.unresolvedTo) : null;
    out.push({
      skill: 'onion-architecture',
      rule: name.match(/^R\d+/)?.[0] ?? name,
      severity,
      file,
      line,
      quote: line ? lines[line - 1].trim() : '',
      problem: `${name}: imports ${v.unresolvedTo ?? v.to}`,
      fix: comments[name] ?? 'Fix the dependency direction (onion-architecture SKILL.md); never extend the baseline.',
      source: 'depcruise',
      verified: true,
    });
  }
  return out;
}

// ---------------------------------------------------------------- grounding and verdict

const RANK = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function normalizePath(p, root) {
  if (typeof p !== 'string' || !p.trim()) return null;
  let s = p.trim().replace(/\\/g, '/');
  if (root && s.startsWith(`${root}/`)) s = s.slice(root.length + 1);
  return s.replace(/^\.\//, '').replace(/^[ab]\//, '');
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", '#39': "'" };
/** Model output sometimes arrives HTML-escaped (`=&gt;` for `=>`, seen in a real run). */
export const decodeEntities = (s) => String(s ?? '').replace(/&(lt|gt|amp|quot|apos|#39);/g, (_, e) => ENTITIES[e]);

/** True when `quote` (as given or entity-decoded) appears within 3 lines of `line`, whitespace-insensitive. */
export function quoteMatches(lines, line, quote) {
  const windowText = lines.slice(Math.max(0, line - 4), line + 3).map(norm).join(' ');
  return [quote, decodeEntities(quote)].some((v) => {
    const q = norm(v).replace(/(?:…|\.\.\.)$/, '').trim();
    return q.length >= 3 && windowText.includes(q);
  });
}

function downgradeReason(f, entry, readLines) {
  if (f.source === 'llm' && f.verified !== true) return 'not confirmed by the verifier';
  if (f.line === null) return f.source === 'depcruise' ? null : 'no line number';
  if (!isAddedLine(entry, f.line)) return 'line is outside the added lines (pre-existing code)';
  if (f.source === 'llm') {
    const lines = readLines(f.file);
    if (lines && !quoteMatches(lines, f.line, f.quote)) return 'quote does not match the file near that line';
  }
  return null;
}

/**
 * Validates findings against the manifest. Drops findings with no rule, an unknown skill, a file outside
 * the diff or a file not routed to that skill; downgrades a CRITICAL to WARNING when it is unverified (LLM),
 * off the added lines, or its quote does not match. Returns { findings (deduped, sorted), dropped }.
 */
export function groundFindings(input, manifest, readLines = () => null) {
  const byPath = new Map(manifest.files.map((f) => [f.path, f]));
  const kept = [];
  const dropped = [];
  for (const raw of input) {
    const f = {
      skill: raw?.skill,
      rule: typeof raw?.rule === 'string' ? raw.rule.trim() : '',
      severity: String(raw?.severity ?? '').trim().toUpperCase(),
      file: normalizePath(raw?.file, manifest.root),
      line: Number.isInteger(raw?.line) && raw.line > 0 ? raw.line : null,
      quote: typeof raw?.quote === 'string' ? raw.quote : '',
      problem: norm(decodeEntities(raw?.problem)),
      fix: norm(decodeEntities(raw?.fix)),
      source: raw?.source === 'depcruise' ? 'depcruise' : 'llm',
      verified: raw?.verified === true,
      notes: [],
    };
    if (raw?.verifierNote) f.notes.push(`verifier: ${norm(raw.verifierNote)}`);
    const drop = (reason) => dropped.push({ ...f, reason });
    if (!SKILLS[f.skill]) { drop(`unknown skill "${raw?.skill}"`); continue; }
    if (!f.rule) { drop('missing rule ID'); continue; }
    const entry = byPath.get(f.file);
    if (!entry) { drop('file is not in the diff'); continue; }
    if (!entry.skills.includes(f.skill)) { drop(`file is not routed to ${f.skill}`); continue; }
    if (!SEVERITIES.includes(f.severity)) {
      f.notes.push(`unknown severity "${raw?.severity}" → WARNING`);
      f.severity = 'WARNING';
    }
    if (f.severity === 'CRITICAL') {
      const why = downgradeReason(f, entry, readLines);
      if (why) {
        f.severity = 'WARNING';
        f.downgradedFrom = 'CRITICAL';
        f.notes.push(`downgraded from CRITICAL: ${why}`);
      }
    }
    kept.push(f);
  }
  return { findings: sortFindings(dedupe(kept)), dropped };
}

function dedupe(findings) {
  const best = new Map();
  for (const f of findings) {
    const key = `${f.file}:${f.line ?? '-'}:${f.rule}`;
    const prev = best.get(key);
    if (!prev) { best.set(key, f); continue; }
    const better = RANK[f.severity] < RANK[prev.severity] || (RANK[f.severity] === RANK[prev.severity] && f.source === 'depcruise');
    const [win, lose] = better ? [f, prev] : [prev, f];
    win.notes = [...new Set([...win.notes, ...lose.notes, `duplicate from ${lose.source} merged`])];
    best.set(key, win);
  }
  return [...best.values()];
}

export const sortFindings = (fs) =>
  [...fs].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

/**
 * gateMode "warn" reports but never blocks. strict: a failed LLM review blocks too.
 * Returns { counts, reasons, wouldBlock, blocked }.
 */
export function computeVerdict({ findings, llm, gateMode = 'block', strict = false }) {
  const counts = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of findings) counts[f.severity]++;
  const reasons = [];
  if (counts.CRITICAL > 0) reasons.push(`${counts.CRITICAL} CRITICAL finding(s)`);
  if (strict && llm?.status === 'failed') reasons.push('the LLM review failed and PR_SELF_REVIEW_STRICT=1');
  if (strict && llm?.verifier?.status === 'failed') reasons.push('the verifier failed and PR_SELF_REVIEW_STRICT=1');
  const wouldBlock = reasons.length > 0;
  return { counts, reasons, wouldBlock, blocked: wouldBlock && gateMode !== 'warn' };
}

/**
 * Reads `claude -p --output-format json --json-schema …` output → { status, <key>: [...], costUsd, reason }.
 * `key` is the array the schema requires: "findings" (review) or "verdicts" (verifier).
 */
export function parseClaudeOutput(text, key = 'findings') {
  const fail = (reason, costUsd = null) => ({ status: 'failed', reason, [key]: [], costUsd });
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return fail('claude output is not JSON');
  }
  if (Array.isArray(obj)) obj = obj.findLast?.((m) => m?.type === 'result') ?? obj.at(-1);
  const costUsd = typeof obj?.total_cost_usd === 'number' ? obj.total_cost_usd : null;
  if (obj?.is_error || (obj?.subtype && obj.subtype !== 'success')) {
    return fail(norm(obj.result || obj.subtype || 'claude reported an error').slice(0, 300), costUsd);
  }
  // A session started with --agent and a restricted `tools:` list answers in text even with --json-schema
  // (seen with the verifier), so fall back to the JSON block in `result`.
  const so = Array.isArray(obj?.structured_output?.[key]) ? obj.structured_output : jsonFromText(obj?.result, key);
  if (!so) return fail(`no ${key} in claude output (neither structured_output nor a JSON block in result)`, costUsd);
  return { status: 'ok', [key]: so[key], costUsd };
}

/** First JSON object in `text` (a ```json fence, else the outermost braces) whose `key` is an array, or null. */
export function jsonFromText(text, key) {
  if (typeof text !== 'string') return null;
  const candidates = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (Array.isArray(parsed?.[key])) return parsed;
    } catch {
      // not this one
    }
  }
  return null;
}

/** LLM findings the verifier must judge, in the order the verdict indexes refer to. */
export const criticalCandidates = (findings) =>
  findings.map((f, i) => ({ i, f })).filter(({ f }) => String(f?.severity ?? '').toUpperCase() === 'CRITICAL');

/**
 * Applies verifier verdicts ({ index, confirmed, note }, index = position in criticalCandidates) to the LLM
 * findings: confirmed → verified: true, anything else → verified: false with the note. Returns a new array.
 */
export function applyVerdicts(findings, verdicts) {
  const out = findings.map((f) => ({ ...f }));
  const byIndex = new Map((verdicts ?? []).filter((v) => Number.isInteger(v?.index)).map((v) => [v.index, v]));
  criticalCandidates(findings).forEach(({ i }, k) => {
    const v = byIndex.get(k);
    out[i].verified = v?.confirmed === true;
    out[i].verifierNote = v ? norm(v.note) : 'the verifier returned no verdict for this finding';
  });
  return out;
}

// ---------------------------------------------------------------- rendering

const cell = (s) => norm(s).replace(/\|/g, '\\|');
const loc = (f) => (f.line ? `${f.file}:${f.line}` : f.file);

export function verdictWord(report) {
  if (report.blocked) return 'BLOCKED';
  if (report.wouldBlock) return 'WOULD BLOCK (PR_SELF_REVIEW_MODE=warn)';
  return 'PASS';
}

export function renderMarkdown(r) {
  const out = [`# pr-self-review — ${verdictWord(r)}`, ''];
  out.push(`- Diff: ${r.mode} · ${r.fileCount} file(s) in scope · key \`${r.key}\``);
  out.push(`- Verdict: ${r.reasons.length ? r.reasons.join('; ') : 'no CRITICAL findings'}`);
  out.push(`- Counts: ${r.counts.CRITICAL} CRITICAL · ${r.counts.WARNING} WARNING · ${r.counts.SUGGESTION} SUGGESTION`);
  const llmState = r.llm.status === 'pending' ? 'not run (dependency-cruiser blocked first)' : r.llm.status;
  out.push(`- LLM review: ${llmState}${r.llm.reason ? ` (${r.llm.reason})` : ''}${r.llm.costUsd != null ? ` · $${r.llm.costUsd.toFixed(2)}` : ''}`);
  if (r.llm.verifier) out.push(`- Verifier: ${r.llm.verifier.status}${r.llm.verifier.reason ? ` (${r.llm.verifier.reason})` : ''}`);
  out.push(`- dependency-cruiser: ${r.depcruise.available === false ? `unavailable (${r.depcruise.reason})` : r.depcruise.ran ? 'ran' : 'not needed'}`);
  for (const sev of SEVERITIES) {
    const list = r.findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    out.push('', `## ${sev} (${list.length})`, '', '| Rule | Location | Problem | Fix | Source | Notes |', '| --- | --- | --- | --- | --- | --- |');
    for (const f of list) {
      out.push(`| ${cell(f.rule)} | \`${cell(loc(f))}\` | ${cell(f.problem)} | ${cell(f.fix)} | ${f.skill} · ${f.source} | ${cell(f.notes.join('; '))} |`);
    }
  }
  if (r.dropped.length) {
    out.push('', `## Dropped (${r.dropped.length})`, '', 'Findings that failed validation; they never count toward the verdict.', '');
    for (const d of r.dropped) out.push(`- ${d.rule || '?'} \`${loc(d)}\` — ${d.reason}`);
  }
  if (r.warnings.length) {
    out.push('', '## Warnings', '');
    for (const w of r.warnings) out.push(`- ${w}`);
  }
  return `${out.join('\n')}\n`;
}

/** Short terminal summary (what a git hook prints). */
export function renderSummary(r, { reportPath, cached = false, maxLines = 25 } = {}) {
  const c = r.counts;
  const cost = r.llm.costUsd != null ? `, $${r.llm.costUsd.toFixed(2)}` : '';
  const out = [`pr-self-review: ${verdictWord(r)} — ${c.CRITICAL} CRITICAL, ${c.WARNING} WARNING, ${c.SUGGESTION} SUGGESTION (${r.mode}, ${r.fileCount} file(s)${cost}${cached ? ', cached' : ''})`];
  if (r.llm.status === 'skipped' || r.llm.status === 'failed') out.push(`  ! LLM review ${r.llm.status}: ${r.llm.reason ?? ''} — only dependency-cruiser counted`);
  if (r.llm.verifier?.status === 'failed') out.push(`  ! verifier failed: ${r.llm.verifier.reason ?? ''} — LLM CRITICAL findings could not be confirmed and do not block`);
  if (r.depcruise.available === false) out.push(`  ! dependency-cruiser unavailable: ${r.depcruise.reason}`);
  const shown = r.findings.filter((f) => f.severity !== 'SUGGESTION');
  for (const f of shown.slice(0, maxLines)) out.push(`  ${f.severity.padEnd(8)} ${f.rule} ${loc(f)} — ${f.problem}`);
  if (shown.length > maxLines) out.push(`  … ${shown.length - maxLines} more in the report`);
  for (const w of r.warnings) out.push(`  ! ${w}`);
  if (reportPath) out.push(`  Report: ${reportPath}`);
  if (r.blocked) out.push(`  Blocked by: ${r.reasons.join('; ')}. Fix it and commit again (bypass once, not recommended: git commit --no-verify).`);
  return `${out.join('\n')}\n`;
}
