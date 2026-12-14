// Covers: Run case on a draft (EP-AC34, A15), a saved case's single run (EP-AC35), manual cases (EP-AC38–EP-AC40),
// skill runs with a chosen agent and only that skill attached (EP-AC42), owner/kind separation of runs (EP-AC43),
// single-case run limits and the missing-key path (EP-AC44). Fake ports and a fake LLM only: no model call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvalExpectation, Review } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { EvalCaseService } from '../src/modules/eval/application/case-service.js';
import { EvalReportService } from '../src/modules/eval/application/report-service.js';
import { EvalRunService } from '../src/modules/eval/application/run-service.js';
import { MAX_CASES_PER_AGENT } from '../src/modules/eval/constants.js';
import type { EvalAgentConfig, EvalCallContext, EvalFinding } from '../src/modules/eval/ports.js';
import { ConfigError } from '../src/platform/errors.js';
import {
  FakeAgentSource,
  FakeCaseStore,
  FakeDiffSource,
  FakeFindingSource,
  FakeRunStore,
  FakeSkillSource,
  SpyLlm,
  collectBackground,
} from './helpers/eval-fakes.js';

const WS = 'ws1';
const NOW = new Date('2026-12-14T10:00:00Z');
const SKILL = { kind: 'skill', id: 'sk1' } as const;

const FINDING_DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,4 @@',
  ' const a = 1;',
  '+const b = query(req.body);',
  '+const c = 3;',
  ' const d = 4;',
  '',
].join('\n');
// Pasted without `diff --git` and without a/ b/ prefixes, as a user would paste it in the case editor.
const PASTED = ['--- src/config.ts', '+++ src/config.ts', '@@ -10,2 +10,3 @@', ' port: 3000,', '+stripeKey: KEY,', ' redis: url,'].join('\n');
const PR = { title: 'Add config', description: 'Reads the config.' };

const agentConfig = (id: string, name: string, over: Partial<EvalAgentConfig> = {}): EvalAgentConfig => ({
  id, name, model: 'm', enabled: true, version: 3, provider: 'openrouter', systemPrompt: `PROMPT-${id}`,
  strategy: 'single-pass', skills: [{ id: 'linked', name: 'Linked', version: 2, type: 'rule', body: 'LINKED-SKILL-BODY' }],
  ...over,
});
const finding = (over: Partial<EvalFinding> = {}): EvalFinding => ({
  id: 'f1', file: 'src/a.ts', startLine: 2, endLine: 3, severity: 'CRITICAL', category: 'security',
  title: 'SQL injection', decision: 'dismissed', reviewId: 'r1', agentId: 'ag1',
  pr: { id: 'pr1', number: 7, title: 'Add query', body: 'body', base: 'main', headSha: 'abc' },
  repo: { id: 'rp1', owner: 'o', name: 'n' },
  ...over,
});
const expectation = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
  type: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 3, severity: 'CRITICAL', category: 'security', title: null,
  ...over,
});
const configExpectation = (over: Partial<EvalExpectation> = {}): EvalExpectation =>
  expectation({ file: 'src/config.ts', start_line: 11, end_line: 11, ...over });

/** A review with one finding on `file:line` (the fake model's answer). */
const reviewAt = (file: string, line: number): Review => ({
  verdict: 'comment', summary: '', score: 60,
  findings: [{ id: 'x', severity: 'CRITICAL', category: 'security', title: 't', file, start_line: line, end_line: line, rationale: 'r', confidence: 0.9 }],
});
/** The file the fake model is reviewing, read from the diff in its input. */
const fileIn = (messages: { content: string }[]): string =>
  /\+\+\+ b\/(\S+)/.exec(messages.map((m) => m.content).join('\n'))?.[1] ?? '';
const promptOf = (llm: SpyLlm, i = 0): string => (llm.messages[i] ?? []).map((m) => m.content).join('\n');

function setup(opts: { respond?: (file: string) => Review | Promise<Review>; agents?: EvalAgentConfig[]; noKey?: boolean } = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  const cases = new FakeCaseStore();
  const runs = new FakeRunStore();
  const agents = new FakeAgentSource();
  for (const a of opts.agents ?? [agentConfig('ag1', 'Security Reviewer'), agentConfig('ag2', 'Alpha Reviewer')]) agents.add(WS, a);
  const skills = new FakeSkillSource();
  skills.add(WS, { id: 'sk1', name: 'secret-gate', version: 5, type: 'security', body: 'SKILL-UNDER-TEST', enabled: false });
  const findings = new FakeFindingSource();
  findings.add(WS, finding());
  const diffs = new FakeDiffSource();
  diffs.set('f1', FINDING_DIFF);
  const llm = new SpyLlm(
    (req) => (opts.respond ?? ((file) => reviewAt(file, file === 'src/a.ts' ? 2 : 11)))(fileIn(req.messages as { content: string }[])),
    { costUsd: 0.02 },
  );
  const bg = collectBackground();
  const now = () => new Date();
  const caseSvc = new EvalCaseService({ cases, runs, agents, skills, findings, diffs, now });
  const runSvc = new EvalRunService({
    cases, runs, agents, skills, drafts: caseSvc, now, background: bg.background, verbose: false,
    parseDiff: parseUnifiedDiff,
    getLlm: async () => {
      if (opts.noKey) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return llm;
    },
  });
  const reportSvc = new EvalReportService({ cases, runs, agents, skills });
  const ctx: EvalCallContext = { correlationId: 'c1' };
  return { cases, runs, agents, skills, llm, bg, caseSvc, runSvc, reportSvc, ctx };
}

const code = (p: Promise<unknown>) =>
  p.then(() => null, (e: { code: string; statusCode: number; details?: { field?: string } }) => e);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Run case on an unsaved draft (EP-AC34, A15)', () => {
  it('runs the preview draft once against the producing agent and stores neither a case nor a run', async () => {
    const s = setup();
    const out = await s.runSvc.runFindingDraft(WS, 'f1', { name: 'sql-injection', expectation: expectation({ type: 'must_not_flag' }) }, s.ctx);
    // exactly one engine review for one case
    expect(s.llm.calls).toHaveLength(1);
    // the result is scored like a run: the model flagged line 2, so the must_not_flag draft fails with 1 match
    expect(out.result).toMatchObject({ status: 'failed', case_name: 'sql-injection', cost_usd: 0.02 });
    // "got N" counts the findings at the expected location
    expect(out.result.findings.filter((f) => f.matches)).toHaveLength(1);
    // a draft run is not stored: no run id, no case id, the producing agent's snapshot data
    expect(out).toMatchObject({ run_id: null, case_id: null, agent_id: 'ag1', agent_version: 3, model: 'm' });
    // nothing was written: no case (an unconfirmed must_not_flag never enters storage) and no run
    expect(await s.cases.countByOwner(WS, 'ag1')).toBe(0);
    // no run row of any kind
    expect(s.runs.all()).toHaveLength(0);
  });

  it('rejects a draft range that touches no changed line with 422 and no model call', async () => {
    const s = setup();
    const err = await code(s.runSvc.runFindingDraft(WS, 'f1', { name: 'n', expectation: expectation({ start_line: 1, end_line: 1 }) }, s.ctx));
    // the same validation as Save applies (EP-AC5), naming the field
    expect(err).toMatchObject({ statusCode: 422, code: 'invalid_expectation' });
    // nothing reached the model
    expect(s.llm.calls).toHaveLength(0);
  });

  it('runs a typed manual draft with its normalised diff, storing nothing', async () => {
    const s = setup();
    const out = await s.runSvc.runDraft(WS, 'ag1', { name: 'stripe-key-leak', expectation: configExpectation(), input: { diff: PASTED, pr: PR } }, s.ctx);
    // a finding on the added line passes the must_find draft
    expect(out.result).toMatchObject({ status: 'passed', expectation: { file: 'src/config.ts' } });
    // the model saw the diff with completed headers
    expect(promptOf(s.llm)).toContain('+++ b/src/config.ts');
    // nothing was stored
    expect(s.runs.all()).toHaveLength(0);
  });

  it('an unusable pasted diff is a 422 on input.diff, before any model call (EP-AC38)', async () => {
    const s = setup();
    const err = await code(s.runSvc.runDraft(WS, 'ag1', { name: 'n', expectation: configExpectation(), input: { diff: 'not a diff', pr: PR } }, s.ctx));
    // the error names the input field
    expect(err).toMatchObject({ statusCode: 422, code: 'invalid_input', details: { field: 'input.diff' } });
    // no model call
    expect(s.llm.calls).toHaveLength(0);
  });

  it('a provider without an API key answers 500 config_error before any model call (EP-AC44)', async () => {
    const s = setup({ noKey: true });
    const err = await code(s.runSvc.runFindingDraft(WS, 'f1', { name: 'n', expectation: expectation() }, s.ctx));
    // the configuration error surfaces as 500 config_error
    expect(err).toMatchObject({ statusCode: 500, code: 'config_error' });
    // nothing reached a model and nothing was stored
    expect(s.llm.calls.length + s.runs.all().length).toBe(0);
  });
});

describe('Run one saved case (EP-AC35)', () => {
  it('stores a case run that becomes the case latest outcome and never enters the history (EP-AC43)', async () => {
    const s = setup();
    const saved = await s.caseSvc.createManual(WS, 'ag1', { name: 'stripe-key-leak', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const out = await s.runSvc.runSavedCase(WS, 'ag1', saved.id, undefined, s.ctx);
    // the response names the stored run and the case
    expect(out).toMatchObject({ run_id: expect.any(String), case_id: saved.id, result: { status: 'passed', cost_usd: 0.02 } });
    // one `case` run is stored for the agent, with a one-case dataset and the config snapshot
    expect(s.runs.all().map((r) => [r.stored.kind, r.skillId, r.stored.cases.length, r.stored.config.system_prompt])).toEqual([
      ['case', null, 1, 'PROMPT-ag1'],
    ]);
    const [listed] = await s.caseSvc.list(WS, 'ag1');
    // the case row shows that run as its latest outcome, with duration, cost and finish time
    expect(listed?.last_result).toMatchObject({ run_id: out.run_id, status: 'passed', matches: 1, cost_usd: 0.02, finished_at: NOW.toISOString() });
    // a single case read (the case editor) carries the same latest outcome
    expect((await s.caseSvc.get(WS, 'ag1', saved.id)).last_result?.run_id).toBe(out.run_id);
    // the agent's run history does not list a single-case run
    expect((await s.reportSvc.listRuns(WS, 'ag1')).runs).toHaveLength(0);
    // nor does the dashboard
    expect((await s.reportSvc.dashboard(WS)).recent_runs).toHaveLength(0);
  });

  it('runs from a frozen snapshot: an edit while the case runs does not reach that run', async () => {
    let release: (r: Review) => void = () => undefined;
    const s = setup({ respond: () => new Promise<Review>((r) => (release = r)) });
    const saved = await s.caseSvc.createManual(WS, 'ag1', { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const pending = s.runSvc.runSavedCase(WS, 'ag1', saved.id, undefined, s.ctx);
    await vi.waitFor(() => expect(s.llm.calls).toHaveLength(1));
    await s.caseSvc.update(WS, 'ag1', saved.id, { name: 'renamed', expectation: configExpectation({ type: 'must_not_flag' }) });
    release(reviewAt('src/config.ts', 11));
    const out = await pending;
    // the run scored the snapshot taken at start: original name and must_find type
    expect(out.result).toMatchObject({ case_name: 'c', expectation: { type: 'must_find' }, status: 'passed' });
  });

  it('an unknown case is a 404 with no model call', async () => {
    const s = setup();
    // a case id that does not belong to the owner is not found
    expect(await code(s.runSvc.runSavedCase(WS, 'ag1', 'nope', undefined, s.ctx))).toMatchObject({ statusCode: 404 });
    // nothing reached the model
    expect(s.llm.calls).toHaveLength(0);
  });
});

describe('Manual cases (EP-AC38, EP-AC39, EP-AC40)', () => {
  it('stores a manual case under its owner with source null and the normalised input', async () => {
    const s = setup();
    const saved = await s.caseSvc.createManual(WS, 'ag1', { name: 'stripe-key-leak', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    // the case belongs to the agent, has no finding source, and its files come from the diff headers
    expect(saved).toMatchObject({ agent_id: 'ag1', skill_id: null, source: null, input: { files: ['src/config.ts'], pr: PR } });
    // the stored diff has its file headers completed
    expect(saved.input.diff.startsWith('diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts')).toBe(true);
    const skillCase = await s.caseSvc.createManual(WS, SKILL, { name: 'skill-case', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    // a skill-owned case has skill_id set and no agent
    expect(skillCase).toMatchObject({ agent_id: null, skill_id: 'sk1' });
    // the agent and the skill each list only their own cases
    expect([(await s.caseSvc.list(WS, 'ag1')).map((c) => c.name), (await s.caseSvc.list(WS, SKILL)).map((c) => c.name)]).toEqual([
      ['stripe-key-leak'],
      ['skill-case'],
    ]);
  });

  it('counts against the owner 50-case cap and rejects an expectation outside the diff', async () => {
    const s = setup();
    const draft = { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } };
    // an expectation on a file that is not in the pasted diff is a 422 naming expectation.file
    expect(await code(s.caseSvc.createManual(WS, 'ag1', { ...draft, expectation: configExpectation({ file: 'x.ts' }) }))).toMatchObject({
      statusCode: 422,
      details: { field: 'expectation.file' },
    });
    for (let i = 0; i < MAX_CASES_PER_AGENT; i++) await s.caseSvc.createManual(WS, SKILL, draft);
    // the 51st case of the skill is refused
    expect(await code(s.caseSvc.createManual(WS, SKILL, draft))).toMatchObject({ statusCode: 422, code: 'case_limit' });
    // the agent's own cap is separate
    expect((await s.caseSvc.createManual(WS, 'ag1', draft)).agent_id).toBe('ag1');
  });

  it('keeps a finding case input frozen; a manual input may change and gives a new dataset version', async () => {
    const s = setup();
    const fromFinding = await s.caseSvc.create(WS, 'f1', { name: 'f', expectation: expectation(), confirm_must_not_flag: true });
    const err = await code(s.caseSvc.update(WS, 'ag1', fromFinding.id, { input: { diff: PASTED, pr: PR } }));
    // the input of a case built from a finding cannot be edited
    expect(err).toMatchObject({ statusCode: 422, code: 'input_frozen' });
    // and it is unchanged
    expect((await s.caseSvc.get(WS, 'ag1', fromFinding.id)).input.diff).toBe(FINDING_DIFF);

    await s.caseSvc.remove(WS, 'ag1', fromFinding.id);
    const manual = await s.caseSvc.createManual(WS, 'ag1', { name: 'm', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const first = await s.runSvc.start(WS, 'ag1', s.ctx);
    await s.bg.flush();
    const edited = await s.caseSvc.update(WS, 'ag1', manual.id, { input: { diff: PASTED, pr: { title: 'Other title', description: '' } } });
    // a manual case's input may be edited
    expect(edited.input.pr.title).toBe('Other title');
    const second = await s.runSvc.start(WS, 'ag1', s.ctx);
    // the next suite run has a different dataset version
    expect(second.dataset.version).not.toBe(first.dataset.version);
  });

  it('rejects a new input that no longer fits the current expectation', async () => {
    const s = setup();
    const manual = await s.caseSvc.createManual(WS, 'ag1', { name: 'm', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const other = ['--- a/b.ts', '+++ b/b.ts', '@@ -0,0 +1 @@', '+x'].join('\n');
    // the stored expectation points at src/config.ts, which the new diff no longer holds
    expect(await code(s.caseSvc.update(WS, 'ag1', manual.id, { input: { diff: other, pr: PR } }))).toMatchObject({
      statusCode: 422,
      code: 'invalid_expectation',
    });
  });
});

describe('Skill runs (EP-AC42)', () => {
  it('a skill suite runs with the chosen agent and only the skill under test, stored under the skill', async () => {
    const s = setup();
    await s.caseSvc.createManual(WS, SKILL, { name: 'stripe-key-leak', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const run = await s.runSvc.startSkill(WS, 'sk1', 'ag1', s.ctx);
    await s.bg.flush();
    const [stored] = s.runs.all();
    // the run belongs to the skill and is executed by the chosen agent
    expect([stored?.skillId, run.agent_id, run.agent_name]).toEqual(['sk1', 'ag1', 'Security Reviewer']);
    // the snapshot is the agent's config with exactly one skill: the one under test, with its version
    expect(stored?.stored.config).toMatchObject({ system_prompt: 'PROMPT-ag1', agent_version: 3, skills: [{ id: 'sk1', name: 'secret-gate', version: 5 }] });
    // the model input carries the skill under test (even though it is disabled) ...
    expect(promptOf(s.llm)).toContain('SKILL-UNDER-TEST');
    // ... and not the agent's own linked skill
    expect(promptOf(s.llm)).not.toContain('LINKED-SKILL-BODY');
  });

  it('defaults to the agent of the skill latest run, else the first enabled agent by name', async () => {
    const s = setup();
    await s.caseSvc.createManual(WS, SKILL, { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const first = await s.runSvc.startSkill(WS, 'sk1', undefined, s.ctx);
    await s.bg.flush();
    // with no earlier skill run the first enabled agent by name executes it ("Alpha Reviewer")
    expect(first.agent_id).toBe('ag2');
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await s.runSvc.startSkill(WS, 'sk1', 'ag1', s.ctx);
    await s.bg.flush();
    const third = await s.runSvc.startSkill(WS, 'sk1', undefined, s.ctx);
    // afterwards the default is the agent of the skill's latest run
    expect(third.agent_id).toBe('ag1');
  });

  it('a skill single-case run is stored under the skill and updates the skill case row', async () => {
    const s = setup();
    const c = await s.caseSvc.createManual(WS, SKILL, { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const out = await s.runSvc.runSavedCase(WS, SKILL, c.id, 'ag1', s.ctx);
    // the skill case's latest outcome is that run
    expect((await s.caseSvc.list(WS, SKILL))[0]?.last_result?.run_id).toBe(out.run_id);
    // the run is stored under the skill as a case run
    expect(s.runs.all().map((r) => [r.skillId, r.stored.kind])).toEqual([['sk1', 'case']]);
  });

  it('no enabled agent → 422 no_agent; an unknown skill → 404; neither calls a model', async () => {
    const s = setup({ agents: [agentConfig('ag1', 'Off', { enabled: false })] });
    await s.caseSvc.createManual(WS, SKILL, { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    // without a usable agent the skill run cannot start
    expect(await code(s.runSvc.startSkill(WS, 'sk1', undefined, s.ctx))).toMatchObject({ statusCode: 422, code: 'no_agent' });
    // an unknown skill is not found
    expect(await code(s.runSvc.startSkill(WS, 'nope', 'ag1', s.ctx))).toMatchObject({ statusCode: 404 });
    // no model call happened
    expect(s.llm.calls).toHaveLength(0);
  });
});

describe('Runs kept apart by owner and kind (EP-AC43, A20)', () => {
  it('agent history, skill history and the dashboard each see only their own suite runs', async () => {
    const s = setup();
    const agentCase = await s.caseSvc.createManual(WS, 'ag1', { name: 'a', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    await s.caseSvc.createManual(WS, SKILL, { name: 's', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    const agentRun = await s.runSvc.start(WS, 'ag1', s.ctx);
    await s.bg.flush();
    const skillRun = await s.runSvc.startSkill(WS, 'sk1', 'ag1', s.ctx);
    await s.bg.flush();
    const caseRun = await s.runSvc.runSavedCase(WS, 'ag1', agentCase.id, undefined, s.ctx);
    // the agent's history lists only its own suite run (no skill run, no case run)
    expect((await s.reportSvc.listRuns(WS, 'ag1')).runs.map((r) => r.id)).toEqual([agentRun.id]);
    // the skill's run list holds only the skill suite run, without a callout
    expect(await s.reportSvc.listRuns(WS, SKILL)).toMatchObject({ runs: [{ id: skillRun.id }], callout: null });
    // the dashboard's recent runs hold only agent suite runs
    expect((await s.reportSvc.dashboard(WS)).recent_runs.map((r) => r.id)).toEqual([agentRun.id]);
    // a single-case run is never compared
    expect(await code(s.reportSvc.compare(WS, 'ag1', agentRun.id, caseRun.run_id!))).toMatchObject({ statusCode: 422 });
    // the agent cannot read the skill's run by id
    expect(await code(s.reportSvc.getRun(WS, 'ag1', skillRun.id))).toMatchObject({ statusCode: 404 });
  });

  it('a skill suite running on an agent blocks that agent run all evals with 409 (A20)', async () => {
    const s = setup({ respond: () => new Promise<Review>(() => undefined) });
    await s.caseSvc.createManual(WS, 'ag1', { name: 'a', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    await s.caseSvc.createManual(WS, SKILL, { name: 's', expectation: configExpectation(), input: { diff: PASTED, pr: PR } });
    await s.runSvc.startSkill(WS, 'sk1', 'ag1', s.ctx);
    // the executing agent has a running run, whatever its owner
    expect(await code(s.runSvc.start(WS, 'ag1', s.ctx))).toMatchObject({ statusCode: 409, code: 'run_in_progress' });
  });
});

describe('Single-case run limits (EP-AC44)', () => {
  it('at most 3 single-case runs of one agent are in flight; the 4th is a 429 without a model call', async () => {
    const releases: ((r: Review) => void)[] = [];
    // The first three calls hang until released; later ones answer at once.
    const s = setup({
      respond: () => (releases.length < 3 ? new Promise<Review>((r) => releases.push(r)) : reviewAt('src/config.ts', 11)),
    });
    const draft = { name: 'c', expectation: configExpectation(), input: { diff: PASTED, pr: PR } };
    const pending = [0, 1, 2].map(() => s.runSvc.runDraft(WS, 'ag1', draft, s.ctx));
    await vi.waitFor(() => expect(s.llm.calls).toHaveLength(3));
    // a fourth run of the same agent is refused while three are in flight
    expect(await code(s.runSvc.runDraft(WS, 'ag1', draft, s.ctx))).toMatchObject({ statusCode: 429, code: 'case_run_busy' });
    // the refused run made no model call
    expect(s.llm.calls).toHaveLength(3);
    for (const r of releases) r(reviewAt('src/config.ts', 11));
    await Promise.all(pending);
    // once they finish, a new run is accepted
    expect(await s.runSvc.runDraft(WS, 'ag1', draft, s.ctx).then((o) => o.result.status, () => 'refused')).toBe('passed');
  });
});
