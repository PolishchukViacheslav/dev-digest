// node --test '.claude/skills/pr-self-review/scripts/*.test.mjs'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  annotateDiff,
  applyVerdicts,
  buildChunks,
  computeVerdict,
  criticalCandidates,
  findImportLine,
  groundFindings,
  isAddedLine,
  mapDepcruiseViolations,
  parseClaudeOutput,
  parseUnifiedDiff,
  quoteMatches,
  renderMarkdown,
  renderSummary,
  routeFile,
} from './lib.mjs';

const DIFF = `diff --git a/server/src/modules/a/routes.ts b/server/src/modules/a/routes.ts
index 1111111..2222222 100644
--- a/server/src/modules/a/routes.ts
+++ b/server/src/modules/a/routes.ts
@@ -1,4 +1,6 @@
 import { z } from 'zod';
+import { db } from '../../db/client.js';
+import { eq } from 'drizzle-orm';
 export const a = 1;
-export const b = 2;
+export const b = 3;
 export const c = 4;
@@ -10,2 +12,3 @@ function x() {
   return 1;
+  // added
 }
diff --git a/client/src/app/x/page.tsx b/client/src/app/x/page.tsx
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/client/src/app/x/page.tsx
@@ -0,0 +1,2 @@
+export default function Page() { return null; }
+
diff --git a/docs/old.md b/docs/old.md
deleted file mode 100644
index 4444444..0000000
--- a/docs/old.md
+++ /dev/null
@@ -1 +0,0 @@
-gone
diff --git a/client/src/lib/old-name.ts b/client/src/lib/newName.ts
similarity index 100%
rename from client/src/lib/old-name.ts
rename to client/src/lib/newName.ts
diff --git a/client/public/logo.png b/client/public/logo.png
index 5555555..6666666 100644
Binary files a/client/public/logo.png and b/client/public/logo.png differ
`;

test('parseUnifiedDiff: statuses, paths, added ranges in new-file numbering', () => {
  const files = parseUnifiedDiff(DIFF);
  assert.equal(files.length, 5);
  const [routes, page, gone, renamed, bin] = files;
  assert.equal(routes.path, 'server/src/modules/a/routes.ts');
  assert.equal(routes.status, 'M');
  assert.deepEqual(routes.added, [[2, 3], [5, 5], [13, 13]]);
  assert.equal(routes.addedCount, 4);
  assert.equal(routes.deletedCount, 1);
  assert.equal(page.status, 'A');
  assert.deepEqual(page.added, [[1, 2]]);
  assert.equal(gone.status, 'D');
  assert.equal(gone.path, 'docs/old.md');
  assert.equal(renamed.status, 'R');
  assert.equal(renamed.oldPath, 'client/src/lib/old-name.ts');
  assert.equal(renamed.path, 'client/src/lib/newName.ts');
  assert.equal(renamed.addedCount, 0);
  assert.equal(bin.binary, true);
  assert.ok(routes.raw.startsWith('diff --git a/server/src/modules/a/routes.ts'));
  assert.ok(!routes.raw.includes('client/src/app/x/page.tsx'));
  assert.ok(isAddedLine(routes, 13));
  assert.ok(!isAddedLine(routes, 4));
});

test('parseUnifiedDiff: content lines that look like headers stay content', () => {
  const d = `diff --git a/server/src/x.ts b/server/src/x.ts
--- a/server/src/x.ts
+++ b/server/src/x.ts
@@ -1,2 +1,2 @@
---- old sql comment
+++++ new sql comment
 keep
`;
  const [f] = parseUnifiedDiff(d);
  assert.equal(f.path, 'server/src/x.ts');
  assert.deepEqual(f.added, [[1, 1]]);
  assert.equal(f.deletedCount, 1);
});

test('routeFile: globs and exclusions', () => {
  assert.deepEqual(routeFile('client/src/app/x/page.tsx'), ['react-frontend-architecture', 'react-best-practices', 'next-best-practices']);
  assert.deepEqual(routeFile('client/src/components/Card/Card.tsx'), ['react-frontend-architecture', 'react-best-practices']);
  assert.deepEqual(routeFile('client/src/lib/hooks/useGetAgent.ts'), ['react-frontend-architecture', 'react-best-practices']);
  assert.deepEqual(routeFile('client/src/lib/hooks/reviews.ts'), ['react-frontend-architecture', 'react-best-practices']);
  assert.deepEqual(routeFile('client/src/lib/queries/agentQueries.ts'), ['react-frontend-architecture']);
  assert.deepEqual(routeFile('client/src/lib/env.ts', () => "import 'server-only';\n"), ['react-frontend-architecture', 'next-best-practices']);
  assert.deepEqual(routeFile('client/src/lib/nav.ts', () => "import { useRouter } from 'next/navigation';"), ['react-frontend-architecture', 'next-best-practices']);
  assert.deepEqual(routeFile('client/src/lib/x.ts', () => "'use client';\nexport const A = 1;"), ['react-frontend-architecture', 'next-best-practices']);
  assert.deepEqual(routeFile('client/next.config.mjs'), ['next-best-practices']);
  assert.deepEqual(routeFile('client/src/vendor/shared/contracts/findings.ts'), []);
  assert.deepEqual(routeFile('client/src/types/global.d.ts'), []);
  assert.deepEqual(routeFile('client/messages/en/common.json'), []);
  assert.deepEqual(routeFile('server/src/modules/a/service.ts'), ['onion-architecture']);
  assert.deepEqual(routeFile('server/src/db/migrations/0001_x.ts'), []);
  assert.deepEqual(routeFile('server/test/helpers/pg.ts'), []);
  assert.deepEqual(routeFile('reviewer-core/src/prompt.ts'), []);
  assert.deepEqual(routeFile('docs/README.md'), []);
});

test('buildChunks: one chunk per skill, split when over the line limit', () => {
  const mk = (path, skills, lines) => ({ path, skills, raw: 'x\n'.repeat(lines) });
  const files = [
    mk('client/src/a.tsx', ['react-frontend-architecture', 'react-best-practices'], 10),
    mk('client/src/b.tsx', ['react-frontend-architecture', 'react-best-practices'], 10),
    mk('server/src/c.ts', ['onion-architecture'], 10),
  ];
  const chunks = buildChunks(files, 15);
  assert.deepEqual(chunks.map((c) => c.id), [
    'react-frontend-architecture-1',
    'react-frontend-architecture-2',
    'react-best-practices-1',
    'react-best-practices-2',
    'onion-architecture',
  ]);
  assert.equal(chunks.at(-1).agent, 'pr-review-onion');
  assert.equal(buildChunks(files).length, 3);
});

test('findImportLine and mapDepcruiseViolations', () => {
  const lines = ["import { z } from 'zod';", 'import {', '  db,', "} from '../../db/client.js';", "import { eq } from 'drizzle-orm';"];
  assert.equal(findImportLine(lines, '../../db/client.js'), 4);
  assert.equal(findImportLine(lines, 'drizzle-orm'), 5);
  assert.equal(findImportLine(lines, 'nope'), null);
  const json = {
    summary: {
      violations: [
        { from: 'src/modules/a/routes.ts', to: 'node_modules/drizzle-orm/index.d.ts', unresolvedTo: 'drizzle-orm', rule: { severity: 'error', name: 'R2-routes-are-thin' } },
        { from: 'src/modules/a/routes.ts', to: 'src/db/client.ts', unresolvedTo: '../../db/client.js', rule: { severity: 'ignore', name: 'R2-routes-are-thin' } },
        { from: 'src/modules/b/routes.ts', to: 'src/db/client.ts', unresolvedTo: '../../db/client.js', rule: { severity: 'error', name: 'R2-routes-are-thin' } },
        { from: 'src/modules/a/routes.ts', to: 'src/modules/a/x.ts', rule: { severity: 'warn', name: 'no-circular' } },
      ],
    },
  };
  const out = mapDepcruiseViolations(json, ['server/src/modules/a/routes.ts'], () => lines, { 'R2-routes-are-thin': 'Move queries to a store.' });
  assert.equal(out.length, 2);
  assert.deepEqual(
    { rule: out[0].rule, severity: out[0].severity, line: out[0].line, fix: out[0].fix, source: out[0].source },
    { rule: 'R2', severity: 'CRITICAL', line: 5, fix: 'Move queries to a store.', source: 'depcruise' },
  );
  assert.deepEqual({ rule: out[1].rule, severity: out[1].severity, line: out[1].line }, { rule: 'no-circular', severity: 'WARNING', line: null });
});

const MANIFEST = {
  root: '/repo',
  files: [
    { path: 'server/src/modules/a/routes.ts', skills: ['onion-architecture'], added: [[2, 3], [13, 13]] },
    { path: 'client/src/app/x/page.tsx', skills: ['react-frontend-architecture', 'react-best-practices', 'next-best-practices'], added: [[1, 2]] },
  ],
};
const FILE_LINES = {
  'server/src/modules/a/routes.ts': ["import { z } from 'zod';", "import { db } from '../../db/client.js';", "import { eq } from 'drizzle-orm';", 'export const a = 1;'],
  'client/src/app/x/page.tsx': ['export default function Page() { return null; }', ''],
};
const readLines = (p) => FILE_LINES[p] ?? null;
const llm = (o) => ({ skill: 'onion-architecture', rule: 'R2', severity: 'CRITICAL', file: 'server/src/modules/a/routes.ts', line: 3, quote: "import { eq } from 'drizzle-orm';", problem: 'p', fix: 'f', verified: true, source: 'llm', ...o });

test('groundFindings: a verified, grounded CRITICAL stays CRITICAL', () => {
  const { findings, dropped } = groundFindings([llm()], MANIFEST, readLines);
  assert.equal(dropped.length, 0);
  assert.equal(findings[0].severity, 'CRITICAL');
});

test('groundFindings: downgrades unverified, off-diff, quote-mismatch and line-less CRITICALs', () => {
  const cases = [
    [llm({ verified: false }), 'not confirmed by the verifier'],
    [llm({ line: 4, quote: 'export const a = 1;' }), 'outside the added lines'],
    [llm({ quote: 'await db.select().from(pulls)' }), 'quote does not match'],
    [llm({ line: null }), 'no line number'],
  ];
  for (const [input, why] of cases) {
    const { findings } = groundFindings([input], MANIFEST, readLines);
    assert.equal(findings[0].severity, 'WARNING', why);
    assert.equal(findings[0].downgradedFrom, 'CRITICAL');
    assert.match(findings[0].notes.join(' '), new RegExp(why));
  }
});

test('groundFindings: an LLM finding cannot pose as dependency-cruiser in gate input', () => {
  // gate.mjs forces source=llm on LLM findings; here the raw source decides
  const { findings } = groundFindings([llm({ source: 'depcruise', verified: false, line: null })], MANIFEST, readLines);
  assert.equal(findings[0].severity, 'CRITICAL'); // depcruise findings with no line keep their severity…
  const viaGate = groundFindings([{ ...llm({ verified: false, line: null }), source: 'llm' }], MANIFEST, readLines);
  assert.equal(viaGate.findings[0].severity, 'WARNING'); // …which is why gate.mjs overwrites source on LLM input
});

test('groundFindings: drops findings outside the diff, unrouted, unknown skill or without rule', () => {
  const { findings, dropped } = groundFindings(
    [
      llm({ file: 'server/src/modules/zzz/routes.ts' }),
      llm({ skill: 'react-best-practices' }),
      llm({ skill: 'security' }),
      llm({ rule: '' }),
      llm({ file: '/repo/server/src/modules/a/routes.ts' }),
    ],
    MANIFEST,
    readLines,
  );
  assert.deepEqual(dropped.map((d) => d.reason), ['file is not in the diff', 'file is not routed to react-best-practices', 'unknown skill "security"', 'missing rule ID']);
  assert.equal(findings.length, 1); // absolute path normalized to repo-relative
});

test('groundFindings: dedupes file:line:rule, keeps the stronger and prefers dependency-cruiser', () => {
  const dc = { ...llm(), source: 'depcruise', problem: 'from depcruise' };
  const { findings } = groundFindings([llm({ severity: 'WARNING' }), dc, llm()], MANIFEST, readLines);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].source, 'depcruise');
  assert.equal(findings[0].severity, 'CRITICAL');
});

test('groundFindings: unknown severity becomes WARNING, depcruise CRITICAL on a pre-existing import is downgraded', () => {
  const { findings } = groundFindings(
    [llm({ severity: 'high', rule: 'R3' }), { ...llm({ line: 1, quote: "import { z } from 'zod';", rule: 'R1' }), source: 'depcruise' }],
    MANIFEST,
    readLines,
  );
  const r3 = findings.find((f) => f.rule === 'R3');
  const r1 = findings.find((f) => f.rule === 'R1');
  assert.equal(r3.severity, 'WARNING');
  assert.equal(r1.severity, 'WARNING');
  assert.match(r1.notes.join(' '), /outside the added lines/);
});

test('quoteMatches tolerates whitespace, a trailing ellipsis and multi-line quotes', () => {
  const lines = ['const x = 1;', 'export function f(a,  b) {', '  return a + b;', '}'];
  assert.ok(quoteMatches(lines, 2, 'export function f(a, b) {'));
  assert.ok(quoteMatches(lines, 2, 'export function f(a, b)…'));
  assert.ok(quoteMatches(lines, 3, 'export function f(a, b) { return a + b;'));
  assert.ok(!quoteMatches(lines, 2, 'something else entirely'));
  // real run: the reviewer's quote arrived as "async (req) =&gt; {"
  const route = ["  app.post('/probe', async (req) => {", '    return 1;'];
  assert.ok(quoteMatches(route, 1, "app.post('/probe', async (req) =&gt; {"));
  assert.ok(quoteMatches(['<p>a &gt; b</p>'], 1, '<p>a &gt; b</p>')); // literal entities in code still match
  assert.ok(!quoteMatches(lines, 2, ''));
});

test('computeVerdict: block, warn and strict modes', () => {
  const crit = [{ severity: 'CRITICAL' }, { severity: 'WARNING' }];
  assert.deepEqual(computeVerdict({ findings: crit, llm: { status: 'ok' } }).blocked, true);
  const warn = computeVerdict({ findings: crit, llm: { status: 'ok' }, gateMode: 'warn' });
  assert.equal(warn.blocked, false);
  assert.equal(warn.wouldBlock, true);
  assert.equal(computeVerdict({ findings: [], llm: { status: 'failed' } }).blocked, false);
  assert.equal(computeVerdict({ findings: [], llm: { status: 'failed' }, strict: true }).blocked, true);
  assert.deepEqual(computeVerdict({ findings: crit, llm: { status: 'ok' } }).counts, { CRITICAL: 1, WARNING: 1, SUGGESTION: 0 });
});

test('parseClaudeOutput: structured output, errors, garbage', () => {
  const ok = parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.42, structured_output: { findings: [llm()] } }));
  assert.equal(ok.status, 'ok');
  assert.equal(ok.findings.length, 1);
  assert.equal(ok.costUsd, 0.42);
  const err = parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'error_max_budget_usd', is_error: true, result: 'Budget exceeded' }));
  assert.equal(err.status, 'failed');
  assert.match(err.reason, /Budget exceeded/);
  assert.equal(parseClaudeOutput(JSON.stringify({ type: 'result', subtype: 'success', result: 'hi' })).status, 'failed');
  assert.equal(parseClaudeOutput('not json').status, 'failed');
});

test('annotateDiff: new-file line numbers in a left column, headers untouched', () => {
  const [routes] = parseUnifiedDiff(DIFF);
  const lines = annotateDiff(routes.raw).split('\n');
  assert.equal(lines[0], 'diff --git a/server/src/modules/a/routes.ts b/server/src/modules/a/routes.ts');
  assert.ok(lines.includes('--- a/server/src/modules/a/routes.ts'));
  assert.ok(lines.includes("    1   import { z } from 'zod';"));
  assert.ok(lines.includes("    2 + import { db } from '../../db/client.js';"));
  assert.ok(lines.includes('      - export const b = 2;'));
  assert.ok(lines.includes('    5 + export const b = 3;'));
  assert.ok(lines.includes('   13 +   // added'));
});

test('criticalCandidates + applyVerdicts: verdict index is the position among CRITICAL findings', () => {
  const fs = [llm({ severity: 'WARNING', rule: 'R11' }), llm({ verified: false }), llm({ severity: 'critical', rule: 'R6', verified: false })];
  assert.deepEqual(criticalCandidates(fs).map(({ i }) => i), [1, 2]);
  const out = applyVerdicts(fs, [{ index: 0, confirmed: true, note: 'real' }]);
  assert.equal(out[1].verified, true);
  assert.equal(out[1].verifierNote, 'real');
  assert.equal(out[2].verified, false);
  assert.match(out[2].verifierNote, /no verdict/);
  assert.equal(out[0].verifierNote, undefined);
  assert.equal(fs[1].verified, false); // input untouched
});

test('parseClaudeOutput reads verdicts; computeVerdict blocks on a failed verifier only in strict mode', () => {
  const v = parseClaudeOutput(JSON.stringify({ subtype: 'success', structured_output: { verdicts: [{ index: 0, confirmed: false, note: 'n' }] } }), 'verdicts');
  assert.equal(v.status, 'ok');
  assert.equal(v.verdicts.length, 1);
  assert.equal(parseClaudeOutput(JSON.stringify({ subtype: 'success', structured_output: { findings: [] } }), 'verdicts').status, 'failed');
  // --agent sessions answer in text: the JSON block in `result` is used
  const fenced = parseClaudeOutput(JSON.stringify({ subtype: 'success', result: 'Done.\n```json\n{"verdicts": [{"index": 0, "confirmed": true, "note": "ok"}]}\n```' }), 'verdicts');
  assert.equal(fenced.status, 'ok');
  assert.equal(fenced.verdicts[0].confirmed, true);
  const bare = parseClaudeOutput(JSON.stringify({ subtype: 'success', result: 'Verdicts: {"verdicts": []}' }), 'verdicts');
  assert.equal(bare.status, 'ok');
  assert.equal(parseClaudeOutput(JSON.stringify({ subtype: 'success', result: '```json\n{"other": []}\n```' }), 'verdicts').status, 'failed');
  const llmState = { status: 'ok', verifier: { status: 'failed' } };
  assert.equal(computeVerdict({ findings: [], llm: llmState }).blocked, false);
  assert.equal(computeVerdict({ findings: [], llm: llmState, strict: true }).blocked, true);
});

test('render: markdown report and terminal summary', () => {
  const { findings, dropped } = groundFindings([llm(), llm({ file: 'x.ts' })], MANIFEST, readLines);
  const report = {
    mode: 'staged',
    key: 'abc',
    fileCount: 2,
    findings,
    dropped,
    warnings: ['w1'],
    llm: { status: 'ok', reason: null, costUsd: 0.5 },
    depcruise: { available: true, ran: true },
    ...computeVerdict({ findings, llm: { status: 'ok' } }),
  };
  const md = renderMarkdown(report);
  assert.match(md, /^# pr-self-review — BLOCKED/);
  assert.match(md, /## CRITICAL \(1\)/);
  assert.match(md, /## Dropped \(1\)/);
  const sum = renderSummary(report, { reportPath: '/tmp/report.md' });
  assert.match(sum, /BLOCKED — 1 CRITICAL, 0 WARNING, 0 SUGGESTION \(staged, 2 file\(s\), \$0\.50\)/);
  assert.match(sum, /CRITICAL R2 server\/src\/modules\/a\/routes\.ts:3/);
  assert.match(sum, /git commit --no-verify/);
});
