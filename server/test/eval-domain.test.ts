import { describe, it, expect } from 'vitest';
import { matches, scoreCase, erroredCase, lastResultOf } from '../src/modules/eval/domain/matching.js';
import { computeMetrics, deltaPts, runCost, runStatus } from '../src/modules/eval/domain/metrics.js';
import { datasetVersion, inputFingerprint } from '../src/modules/eval/domain/dataset.js';
import { addedLines, validateExpectationAgainstInput } from '../src/modules/eval/domain/expectation.js';
import {
  buildFrozenInput,
  draftExpectation,
  extractFileDiff,
  proposeCaseName,
  withFileHeaders,
} from '../src/modules/eval/domain/fragment.js';
import { compareRuns, diffLines, type CompareRunLike } from '../src/modules/eval/domain/comparison.js';
import type { CaseCounts, ExpectationLike, FindingLike } from '../src/modules/eval/domain/types.js';
import { FRAGMENT_MAX_CHARS } from '../src/modules/eval/constants.js';

const f = (file: string, s: number, e: number): FindingLike => ({
  file,
  start_line: s,
  end_line: e,
  severity: 'WARNING',
  category: 'bug',
  title: 't',
});
const exp = (type: ExpectationLike['type'], file: string, s: number, e: number): ExpectationLike => ({
  type,
  file,
  start_line: s,
  end_line: e,
});
const score = (expectation: ExpectationLike, kept: FindingLike[], dropped: FindingLike[] = []) =>
  scoreCase({
    caseId: 'c1',
    caseName: 'n',
    expectation,
    kept,
    dropped: dropped.map((finding) => ({ finding, reason: 'not_in_diff' })),
    tokensIn: 1,
    tokensOut: 2,
    costUsd: 0.01,
    durationMs: 5,
  });
const c = (type: CaseCounts['type'], status: CaseCounts['status'], matched: number, kept: number, dropped = 0): CaseCounts => ({
  type,
  status,
  matched,
  kept,
  dropped,
});

const DIFF = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1,3 +1,4 @@',
  ' ctx1',
  '+add2',
  ' ctx3',
  '-old',
  '+add4',
  '',
].join('\n');

describe('eval domain', () => {
  it('M1: same file and overlapping lines match; adjacent lines and another file do not (EP-AC12)', () => {
    const e = exp('must_find', 'a.ts', 10, 20);
    expect(matches(f('a.ts', 20, 25), e)).toBe(true);
    expect(matches(f('a.ts', 5, 10), e)).toBe(true);
    expect(matches(f('a.ts', 21, 25), e)).toBe(false);
    expect(matches(f('a.ts', 1, 9), e)).toBe(false);
    expect(matches(f('b.ts', 10, 20), e)).toBe(false);
    expect(matches(f('A.ts', 10, 20), e)).toBe(false);
  });

  it('M1: reversed and single-line ranges are normalised before the overlap check (EP-AC12)', () => {
    expect(matches(f('a.ts', 20, 10), exp('must_find', 'a.ts', 15, 15))).toBe(true);
    expect(matches(f('a.ts', 15, 15), exp('must_find', 'a.ts', 20, 10))).toBe(true);
    expect(matches(f('a.ts', 7, 7), exp('must_find', 'a.ts', 7, 7))).toBe(true);
    expect(matches(f('a.ts', 7, 7), exp('must_find', 'a.ts', 8, 8))).toBe(false);
  });

  it('must_find passes on ≥ 1 match and must_not_flag on 0; only kept findings are matched (EP-AC12)', () => {
    expect(score(exp('must_find', 'a.ts', 1, 5), [f('a.ts', 3, 3)]).counts.status).toBe('passed');
    expect(score(exp('must_find', 'a.ts', 1, 5), [f('a.ts', 9, 9)]).counts.status).toBe('failed');
    expect(score(exp('must_not_flag', 'a.ts', 1, 5), []).counts.status).toBe('passed');
    expect(score(exp('must_not_flag', 'a.ts', 1, 5), [f('a.ts', 2, 2)]).counts.status).toBe('failed');
    // a dropped finding on the range is never a match
    const r = score(exp('must_find', 'a.ts', 1, 5), [], [f('a.ts', 2, 2)]);
    expect(r.counts).toMatchObject({ status: 'failed', matched: 0, kept: 0, dropped: 1 });
  });

  it('recall, per-case precision, citation pass rate and invalid citations over scored cases; errored cases excluded (EP-AC13)', () => {
    const m = computeMetrics([
      c('must_find', 'passed', 2, 3, 1),
      c('must_find', 'failed', 0, 1, 0),
      c('must_not_flag', 'passed', 0, 0, 1),
      c('must_find', 'errored', 0, 0, 0),
    ]);
    expect(m.recall).toBe(0.5);
    expect(m.precision).toBe(1); // TP 1, FP 0
    expect(m.citation_pass_rate).toBe(4 / 6);
    expect(m).toMatchObject({
      passed: 2,
      scored: 3,
      errored: 1,
      must_find_total: 2,
      must_not_flag_total: 1,
      findings_kept: 4,
      invalid_citations: 2,
    });
  });

  it('a violated must_not_flag lowers precision (EP-AC13)', () => {
    const m = computeMetrics([c('must_find', 'passed', 1, 1), c('must_not_flag', 'failed', 2, 2)]);
    expect(m.precision).toBe(0.5);
  });

  it('only must_not_flag → recall null; zero findings everywhere → recall 0, precision and citation null (EP-AC13)', () => {
    expect(computeMetrics([c('must_not_flag', 'passed', 0, 0)]).recall).toBeNull();
    const m = computeMetrics([c('must_find', 'failed', 0, 0), c('must_not_flag', 'passed', 0, 0)]);
    expect(m.recall).toBe(0);
    expect(m.precision).toBeNull();
    expect(m.citation_pass_rate).toBeNull();
  });

  it('validator rejects a file outside the case files, end < start and a range touching no added line, naming the field (EP-AC5)', () => {
    const input = { diff: DIFF, files: ['a.ts'] };
    expect(validateExpectationAgainstInput(exp('must_find', 'a.ts', 2, 2), input)).toEqual({ ok: true });
    expect(validateExpectationAgainstInput(exp('must_find', 'z.ts', 2, 2), input)).toMatchObject({
      ok: false,
      field: 'expectation.file',
    });
    expect(validateExpectationAgainstInput(exp('must_find', 'a.ts', 4, 2), input)).toMatchObject({
      ok: false,
      field: 'expectation.end_line',
    });
    // line 1 and 3 are context lines only
    expect(validateExpectationAgainstInput(exp('must_find', 'a.ts', 1, 1), input)).toMatchObject({
      ok: false,
      field: 'expectation.start_line',
    });
    expect(validateExpectationAgainstInput(exp('must_find', 'a.ts', 0, 2), input)).toMatchObject({
      ok: false,
      field: 'expectation.start_line',
    });
  });

  it("addedLines counts '+' lines only, not context lines", () => {
    expect([...addedLines(DIFF, 'a.ts')]).toEqual([2, 4]);
    expect(addedLines(DIFF, 'other.ts').size).toBe(0);
    const zero = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -3,2 +2,0 @@\n-x\n-y\n';
    expect(addedLines(zero, 'a.ts').size).toBe(0);
  });

  it('dataset version ignores case order, name, notes and tags, and changes with a range or input edit', () => {
    const input = { diff: 'd', files: ['a.ts'], pr: { title: 't', description: 'x' } };
    const fp = inputFingerprint(input);
    const a = { id: 'a', expectation: exp('must_find', 'a.ts', 1, 2), fingerprint: fp };
    const b = { id: 'b', expectation: exp('must_not_flag', 'a.ts', 3, 4), fingerprint: fp };
    const base = datasetVersion([a, b]);
    expect(base.short).toBe(base.version.slice(0, 8));
    expect(base.version).toHaveLength(64);
    expect(base.cases).toBe(2);
    expect(datasetVersion([b, a]).version).toBe(base.version);
    const renamed = { ...a, name: 'other', notes: 'n', tags: { title: 'x' }, expectation: { ...a.expectation, title: 'x' } };
    expect(datasetVersion([renamed, b]).version).toBe(base.version);
    expect(datasetVersion([{ ...a, expectation: exp('must_find', 'a.ts', 1, 3) }, b]).version).not.toBe(base.version);
    const edited = inputFingerprint({ ...input, pr: { title: 't2', description: 'x' } });
    expect(datasetVersion([{ ...a, fingerprint: edited }, b]).version).not.toBe(base.version);
  });

  it('buildFrozenInput keeps all hunks ≤ 64 KB, only touching hunks above, and fails with fragment_too_large when still above (EP-AC22)', () => {
    const header = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n';
    const small = `${header}@@ -1,1 +1,1 @@\n+x\n`;
    const ok = buildFrozenInput({ fileDiff: small, path: 'a.ts', startLine: 1, endLine: 1, prTitle: 't', prBody: 'b' });
    expect(ok).toMatchObject({ ok: true, input: { diff: small, files: ['a.ts'] }, warnings: [] });

    const filler = '+' + 'y'.repeat(1000) + '\n';
    const hunk = (start: number, n: number) => `@@ -${start},0 +${start},${n} @@\n${filler.repeat(n)}`;
    const big = `${header}${hunk(1, 40)}${hunk(500, 40)}${hunk(1000, 5)}`;
    expect(big.length).toBeGreaterThan(FRAGMENT_MAX_CHARS - 1);
    const big2 = big + hunk(2000, 40);
    expect(big2.length).toBeGreaterThan(FRAGMENT_MAX_CHARS);
    const r = buildFrozenInput({ fileDiff: big2, path: 'a.ts', startLine: 1002, endLine: 1003, prTitle: 't', prBody: 'b' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.input.diff).toContain('@@ -1000,0 +1000,5 @@');
      expect(r.input.diff).not.toContain('+500,');
      expect(r.input.diff).not.toContain('+2000,');
      expect(r.warnings.length).toBe(1);
    }
    // still too large: a touching hunk alone is above the limit
    const huge = `${header}@@ -1,0 +1,80 @@\n${filler.repeat(80)}`;
    expect(buildFrozenInput({ fileDiff: huge, path: 'a.ts', startLine: 1, endLine: 2, prTitle: '', prBody: '' })).toEqual({
      ok: false,
      reason: 'fragment_too_large',
    });
    // no hunk touches the range
    expect(buildFrozenInput({ fileDiff: big2, path: 'a.ts', startLine: 9000, endLine: 9000, prTitle: '', prBody: '' })).toEqual({
      ok: false,
      reason: 'fragment_too_large',
    });
  });

  it('a pr_files patch gets diff --git/---/+++ headers; PR title ≤ 300 and description ≤ 4 000 are clipped', () => {
    const withH = withFileHeaders('src/a.ts', '@@ -1 +1 @@\n+x\n');
    expect(withH.startsWith('diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@')).toBe(true);
    expect([...addedLines(withH, 'src/a.ts')]).toEqual([1]);
    const raw = `${withH}diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n+z\n`;
    expect(extractFileDiff(raw, 'b.ts')?.startsWith('diff --git a/b.ts')).toBe(true);
    expect(extractFileDiff(raw, 'nope.ts')).toBeNull();
    const r = buildFrozenInput({
      fileDiff: withH,
      path: 'src/a.ts',
      startLine: 1,
      endLine: 1,
      prTitle: 'T'.repeat(400),
      prBody: 'B'.repeat(5000),
    });
    if (!r.ok) throw new Error('expected ok');
    expect(r.input.pr.title).toHaveLength(300);
    expect(r.input.pr.description).toHaveLength(4000);
    expect(proposeCaseName('Fix: SQL Injection in /users!!')).toBe('fix-sql-injection-in-users');
    expect(proposeCaseName('!!!')).toBe('case');
    expect(proposeCaseName('a'.repeat(200))).toHaveLength(80);
    const d = draftExpectation({ ...f('a.ts', 0, 3), title: 'x'.repeat(300) }, 'dismissed');
    expect(d.expectation).toMatchObject({ type: 'must_not_flag', start_line: 0 });
    expect(d.expectation.title).toHaveLength(200);
    expect(d.warnings).toHaveLength(1);
    expect(draftExpectation(f('a.ts', 1, 3), 'accepted')).toMatchObject({ warnings: [], expectation: { type: 'must_find' } });
  });

  it('diffLines marks added and removed prompt lines and keeps equal ones (EP-AC17)', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual([
      { op: 'equal', text: 'a' },
      { op: 'remove', text: 'b' },
      { op: 'equal', text: 'c' },
      { op: 'add', text: 'd' },
    ]);
  });

  it('deltas are differences of rounded percentages, null when either side is null; cost delta null when a cost is unknown (EP-AC17)', () => {
    expect(deltaPts(0.666, 0.5)).toBe(67 - 50);
    expect(deltaPts(0.504, 0.496)).toBe(0);
    expect(deltaPts(null, 0.5)).toBeNull();
    expect(deltaPts(0.5, null)).toBeNull();
    const mk = (cost: number | null, recall: number | null): CompareRunLike => ({
      status: 'completed',
      metrics: { ...computeMetrics([]), recall, precision: 1, citation_pass_rate: null },
      cost_usd: cost,
      duration_ms: 100,
      dataset_version: 'v',
      cases: [],
      results: [],
      config: { provider: 'p', model: 'm', strategy: 's', system_prompt: 'x', skills: [] },
    });
    const same = compareRuns(mk(0.01, 0.5), mk(0.03, 0.75));
    expect(same.delta).toEqual({ recall: 25, precision: 0, citation_pass_rate: null, cost_usd: expect.closeTo(0.02, 6), duration_ms: 0 });
    expect(same.same_dataset).toBe(true);
    expect(compareRuns(mk(null, 0.5), mk(0.03, null)).delta).toMatchObject({ cost_usd: null, recall: null });
  });

  it('compareRuns reports dataset, transition and config differences', () => {
    const ex = exp('must_find', 'a.ts', 1, 2);
    const base: CompareRunLike = {
      status: 'completed',
      metrics: null,
      cost_usd: null,
      duration_ms: null,
      dataset_version: 'v1',
      cases: [
        { id: '1', name: 'one', expectation: ex, fingerprint: 'f' },
        { id: '2', name: 'two', expectation: ex, fingerprint: 'f' },
        { id: '3', name: 'three', expectation: ex, fingerprint: 'f' },
      ],
      results: [
        { case_id: '1', case_name: 'one', status: 'passed' },
        { case_id: '2', case_name: 'two', status: 'failed' },
      ],
      config: {
        provider: 'p',
        model: 'm',
        strategy: 's',
        system_prompt: 'a',
        skills: [
          { id: 's1', name: 'sk1', version: 1 },
          { id: 's2', name: 'sk2', version: 1 },
        ],
      },
    };
    const head: CompareRunLike = {
      ...base,
      dataset_version: 'v2',
      cases: [
        { id: '1', name: 'one', expectation: ex, fingerprint: 'f' },
        { id: '2', name: 'two', expectation: { ...ex, end_line: 9 }, fingerprint: 'f' },
        { id: '4', name: 'four', expectation: ex, fingerprint: 'f' },
      ],
      results: [
        { case_id: '1', case_name: 'one', status: 'failed' },
        { case_id: '2', case_name: 'two', status: 'failed' },
        { case_id: '4', case_name: 'four', status: 'passed' },
      ],
      config: { ...base.config, model: 'm2', system_prompt: 'a\nb', skills: [{ id: 's1', name: 'sk1', version: 2 }] },
    };
    const r = compareRuns(base, head);
    expect(r.same_dataset).toBe(false);
    expect(r.dataset_diff).toEqual({ added: ['four'], removed: ['three'], changed: ['two'] });
    expect(r.transitions).toEqual([{ case_id: '1', case_name: 'one', base: 'passed', head: 'failed' }]);
    expect(r.config_diff.model).toEqual(['m', 'm2']);
    expect(r.config_diff.provider).toBeNull();
    expect(r.config_diff.skills).toEqual({ added: [], removed: ['sk2'], version_changed: [{ name: 'sk1', base: 1, head: 2 }] });
    expect(r.config_diff.system_prompt).toEqual([
      { op: 'equal', text: 'a' },
      { op: 'add', text: 'b' },
    ]);
  });

  it('scoreCase lists matching findings first and caps findings and dropped at 50 while counts stay uncapped', () => {
    const kept = [...Array.from({ length: 60 }, (_, i) => f('a.ts', 100 + i, 100 + i)), f('a.ts', 3, 3)];
    const dropped = Array.from({ length: 70 }, () => f('a.ts', 999, 999));
    const { result, counts } = score(exp('must_find', 'a.ts', 1, 5), kept, dropped);
    expect(result.findings).toHaveLength(50);
    expect(result.findings[0]).toMatchObject({ start_line: 3, matches: true });
    expect(result.dropped).toHaveLength(50);
    expect(counts).toMatchObject({ kept: 61, dropped: 70, matched: 1, status: 'passed' });
    expect(lastResultOf(result)).toEqual({ status: 'passed', matches: 1, findings: 50 });
    const err = erroredCase({ id: 'x', name: 'n', expectation: exp('must_find', 'a.ts', 1, 1) }, 'timeout', 7);
    expect(err).toMatchObject({ status: 'errored', error: 'timeout', findings: [], cost_usd: null });
  });

  it('runCost is null when any executed case has an unknown cost; runStatus is failed with 0 scored', () => {
    expect(runCost([{ status: 'passed', cost_usd: 0.1 }, { status: 'failed', cost_usd: 0.2 }])).toBeCloseTo(0.3);
    expect(runCost([{ status: 'passed', cost_usd: 0.1 }, { status: 'failed', cost_usd: null }])).toBeNull();
    expect(runCost([{ status: 'passed', cost_usd: 0.1 }, { status: 'errored', cost_usd: null }])).toBe(0.1);
    expect(runCost([{ status: 'errored', cost_usd: null }])).toBeNull();
    expect(runStatus([{ status: 'errored' }, { status: 'errored' }])).toBe('failed');
    expect(runStatus([])).toBe('failed');
    expect(runStatus([{ status: 'errored' }, { status: 'failed' }])).toBe('completed');
  });
});
