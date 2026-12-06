// End-to-end over the real CLIs (collect → depcruise → gate) in a throwaway git repo. No LLM.
// node --test '.claude/skills/pr-self-review/scripts/*.test.mjs'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = dirname(fileURLToPath(import.meta.url));
let repo;

const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: repo, encoding: 'utf8', ...opts });
const gitc = (...args) => {
  const r = sh('git', args);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const node = (script, args, input) => sh(process.execPath, [join(SCRIPTS, script), ...args], { input, env: { ...process.env, PR_SELF_REVIEW_MODE: '', PR_SELF_REVIEW_STRICT: '' } });
const collect = (...args) => {
  const r = node('collect.mjs', args);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'prsr-'));
  gitc('init', '-q', '-b', 'main');
  gitc('config', 'user.email', 'test@example.com');
  gitc('config', 'user.name', 'test');
  gitc('config', 'commit.gpgsign', 'false');
  put('server/src/modules/a/routes.ts', "import { z } from 'zod';\nexport const a = 1;\n");
  put('client/src/app/x/page.tsx', 'export default function Page() {\n  return null;\n}\n');
  put('docs/README.md', '# docs\n');
  gitc('add', '-A');
  gitc('commit', '-q', '-m', 'base');
});

after(() => rmSync(repo, { recursive: true, force: true }));

test('docs-only staged change is out of scope and writes nothing', () => {
  put('docs/README.md', '# docs\nmore\n');
  gitc('add', 'docs/README.md');
  const s = collect('--staged');
  assert.equal(s.inScope, false);
  assert.equal(s.chunks.length, 0);
  assert.equal(existsSync(join(repo, '.git', 'pr-self-review')), false);
  const shell = node('collect.mjs', ['--staged', '--shell']);
  assert.match(shell.stdout, /^PRSR_IN_SCOPE='0'$/m);
  gitc('reset', '-q', 'docs/README.md');
  gitc('checkout', '--', 'docs/README.md');
});

test('staged change: routing, chunks, partial-staging warning, manifest round trip', () => {
  put('server/src/modules/a/routes.ts', "import { z } from 'zod';\nimport { eq } from 'drizzle-orm';\nexport const a = 1;\n");
  put('client/src/app/x/page.tsx', 'export default function Page() {\n  return <main />;\n}\n');
  gitc('add', 'server/src/modules/a/routes.ts', 'client/src/app/x/page.tsx');
  put('client/src/app/x/page.tsx', 'export default function Page() {\n  return <main>edited later</main>;\n}\n');
  const s = collect('--staged');
  assert.equal(s.inScope, true);
  assert.equal(s.mode, 'staged');
  assert.deepEqual(s.chunks.map((c) => c.agent), ['pr-review-frontend-arch', 'pr-review-react', 'pr-review-next', 'pr-review-onion']);
  const onion = s.chunks.find((c) => c.skill === 'onion-architecture');
  assert.deepEqual(onion.files, [{ path: 'server/src/modules/a/routes.ts', added: '2' }]);
  assert.ok(readFileSync(onion.diff, 'utf8').includes("    2 + import { eq } from 'drizzle-orm';"));
  assert.ok(!readFileSync(onion.diff, 'utf8').includes('page.tsx'));
  assert.equal(s.warnings.length, 1);
  assert.match(s.warnings[0], /client\/src\/app\/x\/page\.tsx also has unstaged changes/);
  const again = collect('--manifest', s.manifest);
  assert.equal(again.headless, true);
  assert.equal(again.dir, s.dir);
  gitc('checkout', '--', 'client/src/app/x/page.tsx');
});

test('gate: deterministic stage passes quietly; LLM CRITICALs block only when grounded and verified', () => {
  const s = collect('--staged');
  const m = JSON.parse(readFileSync(s.manifest, 'utf8'));
  const dc = node('depcruise.mjs', ['--manifest', s.manifest]);
  assert.equal(dc.status, 0, dc.stderr);
  assert.match(dc.stderr, /dependency-cruiser: unavailable/); // no server/node_modules in the temp repo
  const det = node('gate.mjs', ['--manifest', s.manifest, '--stage', 'deterministic']);
  assert.equal(det.status, 0);
  assert.equal(det.stdout, '');

  const finding = { skill: 'onion-architecture', rule: 'R2', severity: 'CRITICAL', file: 'server/src/modules/a/routes.ts', line: 2, quote: "import { eq } from 'drizzle-orm';", problem: 'Drizzle in a route', fix: 'Move it to a store', verified: true };
  const blocked = node('gate.mjs', ['--manifest', s.manifest, '--llm-stdin'], JSON.stringify({ findings: [finding] }));
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.match(blocked.stdout, /BLOCKED — 1 CRITICAL/);
  const report = JSON.parse(readFileSync(join(m.dir, 'report.json'), 'utf8'));
  assert.equal(report.complete, true);
  assert.equal(report.depcruise.available, false);
  assert.ok(readFileSync(join(m.dir, 'report.md'), 'utf8').includes('## CRITICAL (1)'));
  assert.equal(collect('--staged').cached, true);
  assert.equal(node('gate.mjs', ['--report', m.dir]).status, 1);

  const warn = sh(process.execPath, [join(SCRIPTS, 'gate.mjs'), '--report', m.dir], { env: { ...process.env, PR_SELF_REVIEW_MODE: 'warn' } });
  assert.equal(warn.status, 0);
  assert.match(warn.stdout, /WOULD BLOCK/);

  const unverified = node('gate.mjs', ['--manifest', s.manifest, '--llm-stdin'], JSON.stringify({ findings: [{ ...finding, verified: false }] }));
  assert.equal(unverified.status, 0);
  assert.match(unverified.stdout, /PASS — 0 CRITICAL, 1 WARNING/);

  const failed = node('gate.mjs', ['--manifest', s.manifest, '--llm-status', 'failed:claude CLI not found']);
  assert.equal(failed.status, 0);
  assert.match(failed.stdout, /LLM review failed: claude CLI not found/);
  const strict = sh(process.execPath, [join(SCRIPTS, 'gate.mjs'), '--manifest', s.manifest, '--llm-status', 'failed:x'], { env: { ...process.env, PR_SELF_REVIEW_STRICT: '1' } });
  assert.equal(strict.status, 1);

  // headless path: claude.json from the review session + verifier.json from its own session
  const claudeJson = join(m.dir, 'claude.json');
  const verifierJson = join(m.dir, 'verifier.json');
  writeFileSync(claudeJson, JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.3, structured_output: { findings: [{ ...finding, verified: false }, { ...finding, severity: 'WARNING', rule: 'R11' }] } }));
  const crits = JSON.parse(node('gate.mjs', ['--criticals', '--llm-claude-json', claudeJson]).stdout);
  assert.deepEqual(crits.map((c) => [c.index, c.rule]), [[0, 'R2']]);
  writeFileSync(verifierJson, JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.1, structured_output: { verdicts: [{ index: 0, confirmed: true, note: 'Real Drizzle import in a route.' }] } }));
  const confirmed = node('gate.mjs', ['--manifest', s.manifest, '--llm-claude-json', claudeJson, '--verdicts', verifierJson]);
  assert.equal(confirmed.status, 1, confirmed.stderr);
  assert.match(confirmed.stdout, /BLOCKED — 1 CRITICAL, 1 WARNING, 0 SUGGESTION \(staged, 2 file\(s\), \$0\.40\)/);
  writeFileSync(verifierJson, '');
  const noVerifier = node('gate.mjs', ['--manifest', s.manifest, '--llm-claude-json', claudeJson, '--verdicts', verifierJson]);
  assert.equal(noVerifier.status, 0);
  assert.match(noVerifier.stdout, /verifier failed: the verifier produced no output/);

  const runs = readFileSync(join(repo, '.git', 'pr-self-review', 'runs.jsonl'), 'utf8').trim().split('\n');
  assert.ok(runs.length >= 3);
  assert.equal(node('gate.mjs', []).status, 2);
  gitc('reset', '-q');
  gitc('checkout', '--', '.');
});

test('branch mode includes untracked in-scope files and honours pathspecs', () => {
  put('server/src/modules/b/service.ts', 'export class BService {}\n');
  put('notes.txt', 'scratch\n');
  const s = collect('--branch');
  assert.equal(s.mode, 'branch');
  assert.deepEqual(s.chunks.map((c) => c.files.map((f) => f.path)).flat(), ['server/src/modules/b/service.ts']);
  const limited = collect('--branch', 'client');
  assert.equal(limited.inScope, false);
  rmSync(join(repo, 'server/src/modules/b'), { recursive: true });
  rmSync(join(repo, 'notes.txt'));
});
