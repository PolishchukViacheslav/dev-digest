// Covers: manual case input (A19 / EP-AC38, EP-AC39) — diff normalisation, files from headers, input checks;
// owners and the skill-run config rule (A16 / EP-AC42); latest outcome per case (EP-AC35).
import { describe, expect, it } from 'vitest';
import { EvalCaseDraft, EvalManualCaseCreate } from '@devdigest/shared';
import { addedLines, validateExpectationAgainstInput } from '../src/modules/eval/domain/expectation.js';
import { latestResults } from '../src/modules/eval/domain/last-result.js';
import { buildManualInput, filesInDiff, normalizeDiff } from '../src/modules/eval/domain/manual-input.js';
import { defaultSkillAgent, skillRunConfig, toOwner } from '../src/modules/eval/domain/owner.js';

const PR = { title: 'Add config', description: 'Reads the config.' };
const BARE = ['--- src/config.ts', '+++ src/config.ts', '@@ -1,2 +1,3 @@', ' a', '+b', ' c'].join('\n');

describe('normalizeDiff / filesInDiff (A19)', () => {
  it('completes a/ b/ prefixes and the diff --git line of a pasted section', () => {
    const out = normalizeDiff(BARE);
    // a section without `diff --git` gets one, and the paths get their a/ and b/ prefixes
    expect(out.split('\n').slice(0, 3)).toEqual(['diff --git a/src/config.ts b/src/config.ts', '--- a/src/config.ts', '+++ b/src/config.ts']);
    // the added line keeps its new-side number, so an expectation can point at it
    expect([...addedLines(out, 'src/config.ts')]).toEqual([2]);
  });

  it('leaves a git diff alone, converts CRLF, and lists every new-side file once', () => {
    const git = ['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -0,0 +1 @@', '+x'].join('\r\n');
    const two = `${normalizeDiff(git)}\n${BARE}`;
    // an existing `diff --git` header is not duplicated and CRLF becomes LF
    expect(normalizeDiff(git)).toBe(git.replace(/\r\n/g, '\n'));
    // files come from the +++ headers, in order, without the b/ prefix
    expect(filesInDiff(normalizeDiff(two))).toEqual(['x.ts', 'src/config.ts']);
  });

  it('does not read --- / +++ text inside a hunk as a file header', () => {
    const tricky = ['--- a/m.md', '+++ b/m.md', '@@ -1,2 +1,2 @@', '--- old rule', '+++ new rule'].join('\n');
    // the hunk counts bound the body, so its "--- old rule" / "+++ new rule" lines are content
    expect(filesInDiff(normalizeDiff(tricky))).toEqual(['m.md']);
  });

  it('a deleted file has no new-side path', () => {
    const del = ['--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-x', '--- a/k.ts', '+++ b/k.ts', '@@ -0,0 +1 @@', '+k'].join('\n');
    // /dev/null is never a case file
    expect(filesInDiff(normalizeDiff(del))).toEqual(['k.ts']);
  });
});

describe('buildManualInput (EP-AC38, EP-AC39)', () => {
  it('builds the frozen input: normalised diff, files from headers, PR text as typed', () => {
    const built = buildManualInput({ diff: BARE, pr: PR });
    // a valid pasted diff becomes a stored input with its files derived
    expect(built).toMatchObject({ ok: true, input: { files: ['src/config.ts'], pr: PR } });
  });

  it.each([
    ['no file section', 'just some text\n+added', 'no file section'],
    ['no added line', ['--- a/a.ts', '+++ b/a.ts', '@@ -1 +1 @@', ' a'].join('\n'), 'adds no line'],
    ['longer than 65 536 chars', `${BARE}\n${'+x\n'.repeat(22_000)}`, 'longer than'],
    [
      'more than 20 files',
      Array.from({ length: 21 }, (_, i) => `--- a/f${i}.ts\n+++ b/f${i}.ts\n@@ -0,0 +1 @@\n+x`).join('\n'),
      'more than 20 files',
    ],
  ])('rejects a diff with %s, naming input.diff', (_label, diff, reason) => {
    const built = buildManualInput({ diff, pr: PR });
    // an unusable diff is rejected with the field and a reason, before anything is stored or run
    expect(built).toMatchObject({ ok: false, field: 'input.diff' });
    // the reason says what is wrong
    expect(built.ok ? '' : built.reason).toContain(reason);
  });

  it('a manual input is checked against the expectation like a finding fragment (EP-AC5)', () => {
    const built = buildManualInput({ diff: BARE, pr: PR });
    if (!built.ok) throw new Error('fixture must be valid');
    const base = { type: 'must_find' as const, file: 'src/config.ts', severity: null, category: null, title: null };
    // a range on the added line is valid
    expect(validateExpectationAgainstInput({ ...base, start_line: 2, end_line: 2 }, built.input)).toEqual({ ok: true });
    // a range on context lines only touches no changed line
    expect(validateExpectationAgainstInput({ ...base, start_line: 3, end_line: 3 }, built.input)).toMatchObject({ ok: false });
    // a file outside the diff is rejected by field
    expect(validateExpectationAgainstInput({ ...base, file: 'other.ts', start_line: 2, end_line: 2 }, built.input)).toMatchObject({
      ok: false,
      field: 'expectation.file',
    });
  });

  it('the shared Zod shapes bound the name and the diff size at the edge', () => {
    const expectation = { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null };
    const input = { diff: BARE, pr: PR };
    // a name of 81 chars is rejected by the shared contract (the route validates with it)
    expect(EvalManualCaseCreate.safeParse({ name: 'n'.repeat(81), expectation, input }).success).toBe(false);
    // an empty name is rejected too
    expect(EvalCaseDraft.safeParse({ name: '', expectation, input }).success).toBe(false);
    // a diff over 65 536 chars is rejected before the service runs
    expect(EvalCaseDraft.safeParse({ name: 'n', expectation, input: { ...input, diff: 'x'.repeat(65_537) } }).success).toBe(false);
    // a valid draft passes, with an optional agent id
    expect(EvalCaseDraft.safeParse({ name: 'n', expectation, input }).success).toBe(true);
  });
});

describe('owners and skill-run config (A16, EP-AC42)', () => {
  it('a bare string is an agent owner', () => {
    // existing agent callers pass the agent id; it means the agent-owned set
    expect(toOwner('ag1')).toEqual({ kind: 'agent', id: 'ag1' });
    // an explicit owner is kept
    expect(toOwner({ kind: 'skill', id: 'sk1' })).toEqual({ kind: 'skill', id: 'sk1' });
  });

  it('a skill run attaches only the skill under test to the agent config', () => {
    const agent = { id: 'a', systemPrompt: 'P', skills: [{ id: 'other', body: 'OTHER' }] };
    const config = skillRunConfig(agent, { id: 'sk', body: 'UNDER-TEST' });
    // the agent's own skills are replaced by the one skill under test
    expect(config.skills).toEqual([{ id: 'sk', body: 'UNDER-TEST' }]);
    // the rest of the agent config is kept as is
    expect(config.systemPrompt).toBe('P');
    // the agent's config object is not mutated
    expect(agent.skills).toEqual([{ id: 'other', body: 'OTHER' }]);
  });

  it('default executing agent: the latest run agent if it exists, else the first enabled agent by name', () => {
    const agents = [
      { id: 'z', name: 'Zeta', enabled: true },
      { id: 'b', name: 'Beta', enabled: true },
      { id: 'a', name: 'Alpha', enabled: false },
    ];
    // the agent of the skill's latest run wins while it still exists
    expect(defaultSkillAgent('z', agents)).toBe('z');
    // a deleted latest agent falls back to the first enabled agent by name (disabled ones are skipped)
    expect(defaultSkillAgent('gone', agents)).toBe('b');
    // no enabled agent → no default
    expect(defaultSkillAgent(null, [{ id: 'a', name: 'A', enabled: false }])).toBeNull();
  });
});

describe('latestResults (EP-AC35)', () => {
  const r = (caseId: string, status: 'passed' | 'failed', matches: number) => ({
    case_id: caseId, status, error: null, duration_ms: 1800, cost_usd: 0.02,
    findings: Array.from({ length: matches }, () => ({ matches: true })),
  });

  it('the newer of the suite result and the single-case run is the latest outcome', () => {
    const suite = { runId: 'suite', finishedAt: '2026-01-01T10:00:00.000Z', results: [r('c1', 'failed', 0), r('c2', 'passed', 1)] };
    const caseRuns = [
      { runId: 'newer', finishedAt: '2026-01-01T11:00:00.000Z', result: r('c1', 'passed', 1) },
      { runId: 'older', finishedAt: '2026-01-01T09:00:00.000Z', result: r('c2', 'failed', 0) },
    ];
    const out = latestResults(suite, caseRuns);
    // c1 was run on its own after the suite: that run is its latest outcome, with duration and cost
    expect(out.get('c1')).toEqual({
      run_id: 'newer', status: 'passed', error: null, matches: 1, findings: 1, duration_ms: 1800, cost_usd: 0.02,
      finished_at: '2026-01-01T11:00:00.000Z',
    });
    // c2's single-case run is older than the suite, so the suite result stays
    expect(out.get('c2')?.run_id).toBe('suite');
  });

  it('without a suite run, single-case runs alone give outcomes; a never-run case has none', () => {
    const out = latestResults(null, [{ runId: 'x', finishedAt: '2026-01-01T00:00:00.000Z', result: r('c1', 'passed', 2) }]);
    // the single-case run counts its matches
    expect(out.get('c1')?.matches).toBe(2);
    // a case never run has no entry
    expect(out.has('c9')).toBe(false);
  });
});
