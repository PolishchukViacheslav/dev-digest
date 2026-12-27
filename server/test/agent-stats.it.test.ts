// Covers (real Postgres via Testcontainers, fixed Date):
// - stats match SQL counts: accepted / dismissed / untriaged studio findings of the agent in the window (CI-AC26)
// - accept rate over those counts is accepted / (accepted + dismissed), null with no triaged finding (CI-AC26)
// - findings and runs outside the window, of another agent or another workspace are not counted
// - CI runs: their findings count in severity / category totals but never in the accept rate (Q5); their repository
//   and PR number come from ci_runs, cost and duration from agent_runs (CI-AC27, CI-AC29)
// - previous-period cost and accept rate; six severity parts of the window; runs per day; top skills / memory from run
//   traces (memory counted per entry id: an edited entry once, two entries with equal text twice)
// - runs split into local and CI; the newest 20 appear in the run history (CI-AC29, Q24)
// - an unknown agent or one from another workspace is refused
// - performance: cost by agent and by model excludes runs with unknown cost; unknown-cost runs are counted (CI-AC32)
// - performance: a deleted agent's cost shows up as its own "Deleted agent" slice and counts in totals (CI-AC32)
// - performance: task sets per agent include CI runs and feed the comparability check (CI-AC33)
// - APD-AC9: SQL sum of known costs = cost.total_usd = sum of cost_by_agent = sum of cost_by_model (1e-9);
//   runs_total = sum of rows + deleted_agent_runs
// - APD-AC8: the most-active agent is the existing agent with most runs, ties A-Z, never a deleted agent
// - two agents with the same name stay two cost slices and two rows (slices are per agent id)
// - APD-AC12: small_sample is false at 5 decided findings and true at 4; undecided CI findings do not count as decided
// - APD-AC19: a past custom range leaves out later runs, findings, skills and memory; its start is inclusive and its end exclusive
// - APD-AC21: CostSummary invariants hold for provider, estimate and source-not-recorded runs, and for each basis
// - APD-AC22: runs without cost are counted in runs_without_cost and left out of totals, averages and breakdowns
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { AgentStatsRepository } from '../src/modules/agent-stats/repository.js';
import { AgentStatsService } from '../src/modules/agent-stats/service.js';
import { parseStatsWindow } from '../src/modules/agent-stats/domain/window.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

// Fixed "now" (Sunday): only Date is faked, so the pg driver's real timers keep working.
const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
// Windows resolved the way the routes resolve them, against the frozen clock.
const win = (days: 1 | 7 | 30 | 90) => parseStatsWindow({ days: String(days) }, NOW);
const range = (from: string, to: string) => parseStatsWindow({ from, to }, NOW);
/** Costs are doubles; sums of the same numbers may differ in the last bits only. */
const near = (actual: number | null, expected: number) => {
  expect(actual).not.toBeNull();
  expect(Math.abs((actual as number) - expected)).toBeLessThanOrEqual(1e-9);
};
const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

d('agent stats (Testcontainers pg)', () => {
  let pg: PgFixture;
  let repo: AgentStatsRepository;
  let service: AgentStatsService;
  let ws: string;
  let otherWs: string;
  let agentA: string;
  let agentB: string;
  let otherAgent: string;
  let repoId: string;
  let pr1: string;
  let pr2: string;
  let githubRunId = 1000;
  /** Agents a test created on top of the shared ones; removed after each test. */
  const tempAgents: string[] = [];

  const db = () => pg.handle.db;

  async function addReview(agentId: string, prId: string, createdAt: Date, workspaceId = ws) {
    const [r] = await db()
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind: 'review', createdAt })
      .returning();
    return r!.id;
  }
  async function insertAgent(workspaceId: string, name: string) {
    const [a] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
      .returning();
    return a!.id;
  }
  async function tempAgent(name: string) {
    const id = await insertAgent(ws, name);
    tempAgents.push(id);
    return id;
  }
  async function addFindings(reviewId: string, specs: Array<{ state: 'accepted' | 'dismissed' | 'pending'; category?: string; severity?: string }>) {
    await db()
      .insert(t.findings)
      .values(
        specs.map((s, i) => ({
          reviewId,
          file: 'a.ts',
          startLine: i + 1,
          endLine: i + 1,
          severity: s.severity ?? 'WARNING',
          category: s.category ?? 'bug',
          title: `f${i}`,
          rationale: 'r',
          confidence: 0.9,
          acceptedAt: s.state === 'accepted' ? daysAgo(1) : null,
          dismissedAt: s.state === 'dismissed' ? daysAgo(1) : null,
        })),
      );
  }
  async function addRun(over: Partial<typeof t.agentRuns.$inferInsert>) {
    const [r] = await db()
      .insert(t.agentRuns)
      .values({ workspaceId: ws, status: 'done', source: 'local', ranAt: daysAgo(1), ...over })
      .returning();
    return r!.id;
  }
  async function addTrace(runId: string, trace: Record<string, unknown>) {
    await db().insert(t.runTraces).values({ runId, trace });
  }
  /** An ingested CI run, as the CI ingest writes it: agent_runs (source ci) + CI trace + ci_runs with PR and findings. */
  async function addCiRun(opts: {
    agentId: string | null;
    repo: string;
    pr: number;
    ranAt?: Date;
    costUsd?: number | null;
    findings?: Array<{ severity: string; category: string }>;
  }) {
    const ranAt = opts.ranAt ?? daysAgo(1);
    const runId = await addRun({
      agentId: opts.agentId,
      source: 'ci',
      ranAt,
      model: 'ci-model',
      costUsd: opts.costUsd ?? null,
      durationMs: 4000,
    });
    await addTrace(runId, {
      config: { agent: 'x', model: 'ci-model', pr: opts.pr, source: 'ci', repository: opts.repo },
      prompt_assembly: { system: '', user: '', skills: '### Skill: sql (ci)' },
      memory_pulled: [],
      log: [],
    });
    const findings = opts.findings ?? [];
    await db()
      .insert(t.ciRuns)
      .values({
        workspaceId: ws,
        agentRunId: runId,
        githubRunId: githubRunId++,
        runAttempt: 1,
        repo: opts.repo,
        prNumber: opts.pr,
        ranAt,
        status: findings.length > 0 ? 'succeeded' : 'no_findings',
        githubUrl: `https://github.com/${opts.repo}/actions/runs/${githubRunId}`,
        headSha: 'a'.repeat(40),
        critical: findings.filter((f) => f.severity === 'CRITICAL').length,
        warning: findings.filter((f) => f.severity === 'WARNING').length,
        suggestion: findings.filter((f) => f.severity === 'SUGGESTION').length,
        findings: findings.map((f, i) => ({
          severity: f.severity as 'CRITICAL' | 'WARNING' | 'SUGGESTION',
          category: f.category,
          title: `ci${i}`,
          file: 'a.ts',
          start_line: 1,
          end_line: 1,
        })),
      });
    return runId;
  }

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    pg = await startPg();
    await seed(db());
    const [w] = await db().select().from(t.workspaces);
    ws = w!.id;
    const [o] = await db().insert(t.workspaces).values({ name: 'other-stats' } as never).returning();
    otherWs = o!.id;
    const mkAgent = insertAgent;
    agentA = await mkAgent(ws, 'Agent A');
    agentB = await mkAgent(ws, 'Agent B');
    otherAgent = await mkAgent(otherWs, 'Foreign');
    const [r] = await db().insert(t.repos).values({ workspaceId: ws, owner: 'acme', name: 'w', fullName: 'acme/w' }).returning();
    repoId = r!.id;
    const mkPr = async (number: number) => {
      const [p] = await db()
        .insert(t.pullRequests)
        .values({ workspaceId: ws, repoId, number, title: `PR ${number}`, author: 'a', branch: 'b', base: 'main', headSha: 'x', status: 'open' })
        .returning();
      return p!.id;
    };
    pr1 = await mkPr(1);
    pr2 = await mkPr(2);
    repo = new AgentStatsRepository(db());
    service = new AgentStatsService({ store: repo });
    // the seed may add demo runs; every test starts from an empty run history
    await wipe();
  });

  async function wipe() {
    await db().delete(t.findings);
    await db().delete(t.reviews);
    await db().delete(t.ciRuns);
    await db().delete(t.runTraces);
    await db().delete(t.agentRuns);
  }

  afterEach(async () => {
    // resource cleanup: wipe what each test seeded (agents/repos/PRs are shared fixtures)
    await wipe();
    if (tempAgents.length > 0) await db().delete(t.agents).where(inArray(t.agents.id, tempAgents.splice(0)));
  });

  afterAll(async () => {
    vi.useRealTimers();
    await pg?.stop();
  });

  it('stats match the SQL counts of accepted, dismissed and untriaged findings (CI-AC26)', async () => {
    const review = await addReview(agentA, pr1, daysAgo(2));
    await addFindings(review, [
      { state: 'accepted' },
      { state: 'accepted' },
      { state: 'accepted' },
      { state: 'dismissed' },
      { state: 'pending' },
      { state: 'pending' },
    ]);
    // noise that must not count: older than both periods, another agent, another workspace
    await addFindings(await addReview(agentA, pr1, daysAgo(70)), [{ state: 'accepted' }, { state: 'accepted' }]);
    await addFindings(await addReview(agentB, pr1, daysAgo(2)), [{ state: 'dismissed' }]);
    await addFindings(await addReview(otherAgent, pr1, daysAgo(2), otherWs), [{ state: 'dismissed' }]);

    const stats = await service.stats(ws, agentA, win(30));

    const [sqlCounts] = (await db().execute(sql`
      select
        count(*) filter (where f.accepted_at is not null) as accepted,
        count(*) filter (where f.dismissed_at is not null and f.accepted_at is null) as dismissed,
        count(*) filter (where f.accepted_at is null and f.dismissed_at is null) as pending
      from findings f join reviews r on r.id = f.review_id
      where r.workspace_id = ${ws} and r.agent_id = ${agentA} and r.created_at >= ${win(30).start.toISOString()}::timestamptz and r.created_at < ${win(30).end.toISOString()}::timestamptz
    `)) as unknown as Array<{ accepted: string; dismissed: string; pending: string }>;
    // the response equals an independent SQL count over the same rows
    expect([stats.accepted, stats.dismissed, stats.pending]).toEqual([
      Number(sqlCounts!.accepted),
      Number(sqlCounts!.dismissed),
      Number(sqlCounts!.pending),
    ]);
    // and the known fixture: 3 accepted, 1 dismissed, 2 untriaged => 3 / 4
    expect(stats).toMatchObject({ accepted: 3, dismissed: 1, pending: 2, findings_total: 6 });
    expect(stats.accept_rate).toBe(0.75);
  });

  it('has a null accept rate for an agent without triaged findings', async () => {
    await addFindings(await addReview(agentA, pr1, daysAgo(1)), [{ state: 'pending' }]);
    // only untriaged findings => "—"
    expect((await service.stats(ws, agentA, win(30))).accept_rate).toBeNull();
    // an agent with no findings at all behaves the same
    expect((await service.stats(ws, agentB, win(30))).accept_rate).toBeNull();
  });

  it('adds CI findings to the totals but not to the accept rate, and shows CI runs with their PR (Q5, CI-AC29)', async () => {
    await addFindings(await addReview(agentA, pr1, daysAgo(2)), [{ state: 'accepted' }, { state: 'dismissed' }]);
    await addCiRun({
      agentId: agentA,
      repo: 'acme/w',
      pr: 7,
      costUsd: 0.03,
      findings: [
        { severity: 'CRITICAL', category: 'security' },
        { severity: 'SUGGESTION', category: 'style' },
      ],
    });

    const stats = await service.stats(ws, agentA, win(30));

    // the rate is still 1 of 2 studio-triaged; the CI findings are untriaged
    expect(stats).toMatchObject({ accept_rate: 0.5, accepted: 1, dismissed: 1, pending: 2, findings_total: 4 });
    // CI findings appear in the severity and category counts
    expect(stats.findings_by_severity).toEqual({ CRITICAL: 1, WARNING: 2, SUGGESTION: 1 });
    expect(Object.fromEntries(stats.findings_by_category.map((c) => [c.category, c.count]))).toEqual({
      bug: 2,
      security: 1,
      style: 1,
    });
    // the CI run is a run with its repository, PR number (from ci_runs), cost and findings count
    expect(stats).toMatchObject({ runs: 1, runs_ci: 1, runs_local: 0, task_count: 1 });
    expect(stats.run_history[0]).toMatchObject({ source: 'ci', repo: 'acme/w', pr_number: 7, cost_usd: 0.03, findings_count: 2 });
    expect(stats.avg_latency_ms).toBe(4000);
  });

  it('computes previous-period cost and accept rate, six severity parts of the window and runs per day (CI-AC27, CI-AC28)', async () => {
    await addRun({ agentId: agentA, costUsd: 0.2, ranAt: daysAgo(2) });
    await addRun({ agentId: agentA, costUsd: 0.6, ranAt: daysAgo(40) }); // previous span
    await addRun({ agentId: agentA, costUsd: 9, ranAt: daysAgo(70) }); // older than both
    await addFindings(await addReview(agentA, pr1, daysAgo(40)), [
      { state: 'accepted' },
      { state: 'dismissed', severity: 'CRITICAL' },
    ]);
    // 2026-12-14 falls in the fifth fifth-day part of 2026-11-21 .. 2026-12-21
    await addFindings(await addReview(agentA, pr1, new Date('2026-12-14T00:00:00Z')), [
      { state: 'accepted', severity: 'CRITICAL' },
    ]);

    const stats = await service.stats(ws, agentA, win(30));

    // previous span values feed the deltas instead of null
    near(stats.avg_cost_usd, 0.2);
    near(stats.avg_cost_prev_usd, 0.6);
    expect(stats.accept_rate_prev).toBe(0.5);
    // the window is split in six equal parts (5 days each); only the current finding is in them, never the previous span's
    expect(stats.findings_by_bucket).toHaveLength(6);
    expect(stats.findings_by_bucket[4]).toMatchObject({
      start: '2026-12-11T00:00:00.000Z',
      end: '2026-12-16T00:00:00.000Z',
      CRITICAL: 1,
      WARNING: 0,
      SUGGESTION: 0,
      in_progress: false,
      upcoming: false,
    });
    expect(sumOf(stats.findings_by_bucket.map((b) => b.CRITICAL + b.WARNING + b.SUGGESTION))).toBe(1);
    // the part holding "now" is in progress
    expect(stats.findings_by_bucket[5]).toMatchObject({ in_progress: true, upcoming: false });
    // one bucket per day (30), the single run of the window sits on 2026-12-18
    expect(stats.runs_series).toHaveLength(30);
    expect(stats.runs_series.find((p) => p.start === '2026-12-18T00:00:00.000Z')).toEqual({ start: '2026-12-18T00:00:00.000Z', value: 1 });
    expect(sumOf(stats.runs_series.map((p) => p.value))).toBe(1);
  });

  it('lists the most-used skills and most-pulled memory from run traces as shares of runs (CI-AC28)', async () => {
    const r1 = await addRun({ agentId: agentA });
    const r2 = await addRun({ agentId: agentA });
    await addTrace(r1, {
      prompt_assembly: { system: '', user: '', skills: '### Skill: sql (manual)\nbody\n\n### Skill: auth (community)\nbody' },
      memory_pulled: [{ pr: null, text: 'Prefer small PRs' }],
    });
    await addTrace(r2, {
      prompt_assembly: { system: '', user: '', skills: '### Skill: sql (manual)\nbody' },
      memory_pulled: [{ pr: 3, text: `Use parameterised queries ${'x'.repeat(200)}` }, { pr: null, text: 'Prefer small PRs' }],
    });

    const stats = await service.stats(ws, agentA, win(30));

    // sql in both runs, auth in one
    expect(stats.top_skills).toEqual([
      { name: 'sql', share: 1 },
      { name: 'auth', share: 0.5 },
    ]);
    // memory texts (≤ 120 chars) with the share of runs that pulled them
    expect(stats.top_memory).toEqual([
      { text: 'Prefer small PRs', share: 1 },
      { text: `Use parameterised queries ${'x'.repeat(200)}`.slice(0, 120), share: 0.5 },
    ]);
  });

  it('counts most-pulled memory per entry in the shape memory selection writes ({ id, scope, kind, pr, text }) (CI-AC28)', async () => {
    const pulled = (id: string, text: string) => ({ id, scope: 'repo', kind: 'convention', pr: null, text });
    const r1 = await addRun({ agentId: agentA, ranAt: daysAgo(3) });
    const r2 = await addRun({ agentId: agentA, ranAt: daysAgo(2) });
    const r3 = await addRun({ agentId: agentA, ranAt: daysAgo(1) });
    await addTrace(r1, { memory_pulled: [pulled('mem-1', 'Prefer small PRs'), pulled('mem-2', 'Use parameterised queries')] });
    // mem-1 was edited before the second run
    await addTrace(r2, { memory_pulled: [pulled('mem-1', 'Prefer small, focused PRs')] });
    // a different entry with the same text as mem-2
    await addTrace(r3, { memory_pulled: [pulled('mem-3', 'Use parameterised queries')] });

    const stats = await service.stats(ws, agentA, win(30));

    // mem-1 counts once per run under its newest text; mem-2 and mem-3 stay two entries despite equal text
    expect(stats.top_memory).toEqual([
      { text: 'Prefer small, focused PRs', share: 2 / 3 },
      { text: 'Use parameterised queries', share: 1 / 3 },
      { text: 'Use parameterised queries', share: 1 / 3 },
    ]);
  });

  it('splits runs into local and CI, limits history to the 20 newest and skips runs still running', async () => {
    for (let i = 0; i < 22; i++) await addRun({ agentId: agentA, ranAt: daysAgo(2 + i / 10), prId: pr1, costUsd: 0.1 });
    await addRun({ agentId: agentA, source: 'ci' });
    await addRun({ agentId: agentA, status: 'running' });

    const stats = await service.stats(ws, agentA, win(30));

    // 22 local + 1 CI; the running one is not a run yet
    expect(stats).toMatchObject({ runs: 23, runs_local: 22, runs_ci: 1 });
    // history: 20 rows, newest first, the CI run on top
    expect(stats.run_history).toHaveLength(20);
    expect(stats.run_history[0]!.source).toBe('ci');
    expect(stats.run_history[1]).toMatchObject({ source: 'local', repo: 'acme/w', pr_number: 1 });
  });

  it('refuses an unknown agent and an agent of another workspace', async () => {
    // tenancy: another workspace's agent must look like it does not exist
    await expect(service.stats(ws, otherAgent, win(30))).rejects.toThrow(/not found/i);
    await expect(service.stats(ws, '00000000-0000-0000-0000-000000000000', win(30))).rejects.toThrow(/not found/i);
  });

  describe('performance', () => {
    it('cost by model excludes null-cost runs, which are counted as unknown instead of $0 (CI-AC32)', async () => {
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 1 });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.5 });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: 2 });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: null });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: null });

      const perf = await service.performance(ws, win(30));

      const byModel = Object.fromEntries(perf.cost_by_model.map((c) => [c.label, c.usd]));
      // known costs per model
      expect(byModel).toEqual({ 'm-1': 1.5, 'm-2': 2 });
      const byAgent = Object.fromEntries(perf.cost_by_agent.map((c) => [c.label, c.usd]));
      // known costs per agent
      expect(byAgent).toEqual({ 'Agent A': 1.5, 'Agent B': 2 });
      // the two unknown costs are counted, not summed as $0
      expect(perf.cost_unknown_runs).toBe(2);
      expect(perf.cost_total_usd).toBeCloseTo(3.5, 10);
    });

    it('shows the cost of runs whose agent was deleted as a "Deleted agent" slice (CI-AC32)', async () => {
      const [gone] = await db()
        .insert(t.agents)
        .values({ workspaceId: ws, name: 'Gone', provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
        .returning();
      await addRun({ agentId: gone!.id, model: 'm-1', costUsd: 4 });
      await addCiRun({ agentId: gone!.id, repo: 'acme/w', pr: 3, costUsd: 1 });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 2 });
      await db().delete(t.agents).where(eq(t.agents.id, gone!.id));

      const perf = await service.performance(ws, win(30));

      // agent_runs.agent_id was set null: local and CI spend stays visible as one slice
      expect(perf.cost_by_agent.map((c) => ({ label: c.label, usd: c.usd }))).toEqual([
        { label: 'Deleted agent', usd: 5 },
        { label: 'Agent A', usd: 2 },
      ]);
      expect(perf.cost_by_agent[0]!.agent_id).toBeNull();
      // the deleted agent's runs count in the totals but have no row of their own
      expect(perf.runs_total).toBe(3);
      expect(perf.agents.map((a) => a.name)).not.toContain('Gone');
    });

    it('flags agents that reviewed different PRs as not comparable and counts the shared tasks (CI-AC33)', async () => {
      await addRun({ agentId: agentA, prId: pr1 });
      await addRun({ agentId: agentA, prId: pr2 });
      await addRun({ agentId: agentB, prId: pr2 });

      const perf = await service.performance(ws, win(30));

      // A reviewed {1,2}, B reviewed {2}: not the same set, one shared task
      expect(perf).toMatchObject({ comparable: false, shared_task_count: 1 });
      expect(perf.agents.find((a) => a.agent_id === agentA)).toMatchObject({ runs: 2, runs_local: 2, task_count: 2 });
    });

    it('counts CI runs in the task sets, so a CI review of the same PR keeps agents comparable (CI-AC33)', async () => {
      await addRun({ agentId: agentA, prId: pr1 });
      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 1 });

      const perf = await service.performance(ws, win(30));

      // A locally and B in CI both reviewed acme/w#1
      expect(perf).toMatchObject({ comparable: true, shared_task_count: 1 });
      expect(perf.agents.find((a) => a.agent_id === agentB)).toMatchObject({ runs: 1, runs_ci: 1, task_count: 1 });

      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 2 });
      const after = await service.performance(ws, win(30));
      // B's second CI review is a task A did not review
      expect(after).toMatchObject({ comparable: false, shared_task_count: 1 });
    });

    it('computes each agent\'s accept rate from its own studio-triaged findings', async () => {
      await addFindings(await addReview(agentA, pr1, daysAgo(1)), [{ state: 'accepted' }, { state: 'dismissed' }, { state: 'dismissed' }, { state: 'dismissed' }]);
      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 1, findings: [{ severity: 'WARNING', category: 'bug' }] });
      const perf = await service.performance(ws, win(30));
      const a = perf.agents.find((x) => x.agent_id === agentA)!;
      const b = perf.agents.find((x) => x.agent_id === agentB)!;
      // 1 of 4 triaged
      expect(a).toMatchObject({ accepted: 1, dismissed: 3, accept_rate: 0.25 });
      // B has only a CI finding: untriaged, so its rate is "—" (null), not 0
      expect(b).toMatchObject({ accept_rate: null, pending: 1 });
    });
  });

  describe('window figures and cost provenance (APD)', () => {
    /** Delete an agent the way the studio does: its runs keep existing with agent_id null. */
    async function deleteAgent(id: string) {
      await db().delete(t.agents).where(eq(t.agents.id, id));
      tempAgents.splice(tempAgents.indexOf(id), 1);
    }

    it('TOTAL COST equals the SQL sum of known costs and both breakdowns within 1e-9; runs_total = Σ rows + deleted_agent_runs (APD-AC9)', async () => {
      const gone = await tempAgent('Gone');
      // local and CI runs, provider / estimate / source-not-recorded costs, a run without a model, runs without cost
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.1, costSource: 'provider' });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.2, costSource: 'estimate' });
      await addRun({ agentId: agentA, model: null, costUsd: 0.3 });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: 0.000123, costSource: 'provider' });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: null });
      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 4, costUsd: 0.7 });
      await addRun({ agentId: gone, model: 'm-3', costUsd: 1.1, costSource: 'provider' });
      await addRun({ agentId: gone, model: 'm-3', costUsd: null });
      // never counted: still running, and older than the window
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 50, costSource: 'provider', status: 'running' });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 60, costSource: 'provider', ranAt: daysAgo(45) });
      await deleteAgent(gone);

      const w = win(30);
      const perf = await service.performance(ws, w);

      const [counted] = (await db().execute(sql`
        select coalesce(sum(cost_usd), 0)::float8 as total, count(*)::int as runs
        from agent_runs
        where workspace_id = ${ws}
          and status is distinct from 'running'
          and ran_at >= ${w.start.toISOString()}::timestamptz
          and ran_at < ${w.end.toISOString()}::timestamptz
      `)) as unknown as Array<{ total: number; runs: number }>;

      // the card equals an independent SQL sum over the same counted runs, and the known fixture total
      near(perf.cost.total_usd, Number(counted!.total));
      near(perf.cost.total_usd, 0.1 + 0.2 + 0.3 + 0.000123 + 0.7 + 1.1);
      near(perf.cost_total_usd, Number(counted!.total));
      // the donut slices of both breakdowns add up to the same number
      near(sumOf(perf.cost_by_agent.map((c) => c.usd)), Number(counted!.total));
      near(sumOf(perf.cost_by_model.map((c) => c.usd)), Number(counted!.total));
      // the deleted agent's slice and the run without a model are slices of their own
      expect(perf.cost_by_agent.find((c) => c.agent_id === null)).toMatchObject({ label: 'Deleted agent' });
      expect(perf.cost_by_model.map((c) => c.label)).toContain('Unknown model');

      // every counted run is in a row or in deleted_agent_runs
      expect(perf.runs_total).toBe(Number(counted!.runs));
      expect(perf.runs_total).toBe(8);
      expect(perf.deleted_agent_runs).toBe(2);
      expect(sumOf(perf.agents.map((a) => a.runs)) + perf.deleted_agent_runs).toBe(perf.runs_total);
    });

    it('names the existing agent with most runs, ties A–Z, never a deleted agent (APD-AC8)', async () => {
      const gone = await tempAgent('Aardvark (deleted)');
      for (let i = 0; i < 3; i++) await addRun({ agentId: agentA });
      for (let i = 0; i < 3; i++) await addRun({ agentId: agentB });
      // a deleted agent with more runs than anyone, and sorting before everybody by name
      for (let i = 0; i < 6; i++) await addRun({ agentId: gone });
      await deleteAgent(gone);

      const tie = await service.performance(ws, win(30));
      // 3 runs each: the tie goes to the name that sorts first; the deleted agent's 6 runs never win
      expect(tie.most_active_agent).toMatchObject({ agent_id: agentA, name: 'Agent A', runs: 3 });

      await addRun({ agentId: agentB });
      const lead = await service.performance(ws, win(30));
      // one more run beats the alphabetical tie-break
      expect(lead.most_active_agent).toMatchObject({ agent_id: agentB, name: 'Agent B', runs: 4 });
    });

    it('has no most-active agent when only deleted agents have runs, and when the window has no runs (APD-AC8)', async () => {
      const gone = await tempAgent('Gone');
      await addRun({ agentId: gone });
      await deleteAgent(gone);

      const onlyDeleted = await service.performance(ws, win(30));
      // runs_total counts the deleted agent's run, but there is no existing agent to name
      expect(onlyDeleted).toMatchObject({ runs_total: 1, deleted_agent_runs: 1, most_active_agent: null });
      // an empty window names nobody either
      expect((await service.performance(ws, win(1))).most_active_agent).toBeNull();
    });

    it('keeps two agents with the same name apart in the rows and in the cost slices (per agent id)', async () => {
      const twin1 = await tempAgent('Twin');
      const twin2 = await tempAgent('Twin');
      await addRun({ agentId: twin1, costUsd: 1 });
      await addRun({ agentId: twin2, costUsd: 2 });

      const perf = await service.performance(ws, win(30));

      // two slices with the same label, one per agent id, biggest first
      const slices = perf.cost_by_agent.filter((c) => c.label === 'Twin');
      expect(slices.map((c) => ({ id: c.agent_id, usd: c.usd }))).toEqual([
        { id: twin2, usd: 2 },
        { id: twin1, usd: 1 },
      ]);
      // and two table rows
      expect(perf.agents.filter((a) => a.name === 'Twin').map((a) => a.agent_id).sort()).toEqual([twin1, twin2].sort());
    });

    it('small_sample is false at 5 decided findings and true at 4; CI findings are never decided (APD-AC12)', async () => {
      // A: 3 accepted + 2 dismissed = 5 decided; B: 2 + 2 = 4 decided, plus 3 undecided CI findings
      await addFindings(await addReview(agentA, pr1, daysAgo(1)), [
        { state: 'accepted' }, { state: 'accepted' }, { state: 'accepted' }, { state: 'dismissed' }, { state: 'dismissed' },
      ]);
      await addFindings(await addReview(agentB, pr1, daysAgo(1)), [
        { state: 'accepted' }, { state: 'accepted' }, { state: 'dismissed' }, { state: 'dismissed' },
      ]);
      await addCiRun({
        agentId: agentB,
        repo: 'acme/w',
        pr: 5,
        findings: [{ severity: 'WARNING', category: 'bug' }, { severity: 'WARNING', category: 'bug' }, { severity: 'WARNING', category: 'bug' }],
      });

      const perf = await service.performance(ws, win(30));
      const rowA = perf.agents.find((a) => a.agent_id === agentA)!;
      const rowB = perf.agents.find((a) => a.agent_id === agentB)!;
      const statsA = await service.stats(ws, agentA, win(30));
      const statsB = await service.stats(ws, agentB, win(30));

      // 5 decided is enough, 4 is not (the 3 CI findings add up to 7 findings but not to the decided count)
      expect([rowA.small_sample, statsA.small_sample]).toEqual([false, false]);
      expect([rowB.small_sample, statsB.small_sample]).toEqual([true, true]);
      expect(rowB).toMatchObject({ accepted: 2, dismissed: 2, pending: 3 });
      // pooled over both agents: 9 decided
      expect(perf.totals).toMatchObject({ decided: 9, small_sample: false });
    });

    it('the pooled AVG ACCEPT RATE becomes a reliable sample at the fifth decided finding (APD-AC12)', async () => {
      await addFindings(await addReview(agentB, pr1, daysAgo(1)), [
        { state: 'accepted' }, { state: 'accepted' }, { state: 'dismissed' }, { state: 'dismissed' },
      ]);
      const four = await service.performance(ws, win(30));
      // 4 decided: the rate exists but is flagged
      expect(four.totals).toMatchObject({ decided: 4, accept_rate: 0.5, small_sample: true });
      expect(four.most_active_agent).toBeNull();

      await addFindings(await addReview(agentB, pr1, daysAgo(1)), [{ state: 'accepted' }]);
      const five = await service.performance(ws, win(30));
      // 5 decided: no longer small
      expect(five.totals).toMatchObject({ decided: 5, small_sample: false });
      near(five.totals.accept_rate, 0.6);
    });

    it('a past custom range leaves out later runs, findings, skills and memory (APD-AC19)', async () => {
      const w = range('2026-12-01', '2026-12-05');
      const skill = (name: string) => ({ prompt_assembly: { system: '', user: '', skills: `### Skill: ${name} (manual)\nbody` } });
      const mem = (id: string, text: string) => ({ memory_pulled: [{ id, scope: 'repo', kind: 'convention', pr: null, text }] });
      const traced = async (at: string, trace: Record<string, unknown>, over: Partial<typeof t.agentRuns.$inferInsert> = {}) => {
        const id = await addRun({ agentId: agentA, ranAt: new Date(at), ...over });
        await addTrace(id, trace);
        return id;
      };

      // inside: a run on the 3rd, and one exactly at the start (inclusive)
      await traced('2026-12-03T10:00:00Z', { ...skill('sql'), ...mem('m-in', 'in window rule') });
      await traced('2026-12-01T00:00:00Z', skill('edge-start'));
      // outside: exactly at the end (exclusive), later, a CI run later, and the previous span
      await traced('2026-12-06T00:00:00Z', skill('edge-end'));
      await traced('2026-12-10T10:00:00Z', { ...skill('later-skill'), ...mem('m-later', 'later rule') });
      await addCiRun({ agentId: agentA, repo: 'acme/w', pr: 8, ranAt: new Date('2026-12-12T10:00:00Z'), findings: [{ severity: 'CRITICAL', category: 'security' }, { severity: 'WARNING', category: 'bug' }] });
      await traced('2026-11-28T10:00:00Z', skill('prev-skill'), { costUsd: 0.5 });
      // findings: two on the 3rd, one at the start; later ones and one exactly at the end stay out
      await addFindings(await addReview(agentA, pr1, new Date('2026-12-03T10:00:00Z')), [
        { state: 'accepted', severity: 'CRITICAL' },
        { state: 'pending', severity: 'WARNING' },
      ]);
      await addFindings(await addReview(agentA, pr1, new Date('2026-12-01T00:00:00Z')), [{ state: 'pending', severity: 'SUGGESTION' }]);
      await addFindings(await addReview(agentA, pr1, new Date('2026-12-06T00:00:00Z')), [{ state: 'pending' }]);
      await addFindings(await addReview(agentA, pr1, new Date('2026-12-10T10:00:00Z')), [{ state: 'pending' }, { state: 'dismissed' }, { state: 'dismissed' }]);

      const stats = await service.stats(ws, agentA, w);

      // the window echo describes the past range, not "now"
      expect(stats.window).toMatchObject({
        kind: 'custom',
        preset_days: null,
        days: 5,
        from: '2026-12-01',
        to: '2026-12-05',
        start: '2026-12-01T00:00:00.000Z',
        end: '2026-12-06T00:00:00.000Z',
        ends_now: false,
        series_unit: 'day',
      });
      expect(stats.window_days).toBe(5);
      // only the two runs inside [start, end)
      expect(stats).toMatchObject({ runs: 2, runs_local: 2, runs_ci: 0, findings_total: 3, last_run_at: '2026-12-03T10:00:00.000Z' });
      expect(stats.findings_by_severity).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 1 });
      // skills and memory come from the same two runs
      expect(stats.top_skills).toEqual([{ name: 'edge-start', share: 0.5 }, { name: 'sql', share: 0.5 }]);
      expect(stats.top_memory).toEqual([{ text: 'in window rule', share: 0.5 }]);
      // one point per day of the nominal window, none for days after it
      expect(stats.runs_series).toEqual([
        { start: '2026-12-01T00:00:00.000Z', value: 1 },
        { start: '2026-12-02T00:00:00.000Z', value: 0 },
        { start: '2026-12-03T00:00:00.000Z', value: 1 },
        { start: '2026-12-04T00:00:00.000Z', value: 0 },
        { start: '2026-12-05T00:00:00.000Z', value: 0 },
      ]);
      // the whole window is in the past: no part is in progress or upcoming, and the parts hold exactly the 3 findings
      expect(stats.findings_by_bucket.every((b) => !b.in_progress && !b.upcoming)).toBe(true);
      expect(sumOf(stats.findings_by_bucket.map((b) => b.CRITICAL + b.WARNING + b.SUGGESTION))).toBe(3);
      // the previous span is the five days before the range; "data since" is the agent's first run ever
      near(stats.avg_cost_prev_usd, 0.5);
      expect(stats.data_since).toBe('2026-11-28T10:00:00.000Z');

      const perf = await service.performance(ws, w);
      // the comparison screen resolves the same range to the same figures
      expect(perf.window).toEqual(stats.window);
      expect(perf).toMatchObject({ runs_total: 2, deleted_agent_runs: 0 });
      expect(perf.agents.find((a) => a.agent_id === agentA)).toMatchObject({ runs: 2, last_run_at: '2026-12-03T10:00:00.000Z' });
      expect(perf.runs_series).toEqual(stats.runs_series);
    });

    it('CostSummary invariants hold for provider, estimate and source-not-recorded runs, and for every basis (APD-AC21)', async () => {
      const estOnly = await tempAgent('Estimated only');
      const noCost = await tempAgent('No cost');
      // A: two billed, one estimated, one known cost without a stored source, two unknown
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.4, costSource: 'provider', ranAt: daysAgo(1) });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.25, costSource: 'provider', ranAt: daysAgo(2) });
      await addRun({ agentId: agentA, model: 'm-2', costUsd: 0.1, costSource: 'estimate', ranAt: daysAgo(3) });
      await addRun({ agentId: agentA, model: 'm-2', costUsd: 0.05, ranAt: daysAgo(4) });
      await addRun({ agentId: agentA, model: 'm-2', costUsd: null, ranAt: daysAgo(5) });
      await addRun({ agentId: agentA, model: 'm-2', costUsd: null, ranAt: daysAgo(6) });
      // B: billed only; one agent estimated only; one without any known cost
      await addRun({ agentId: agentB, model: 'm-3', costUsd: 0.5, costSource: 'provider' });
      await addRun({ agentId: estOnly, model: 'm-3', costUsd: 0.2, costSource: 'estimate' });
      await addRun({ agentId: noCost, model: 'm-3', costUsd: null });

      const stats = await service.stats(ws, agentA, win(30));
      const perf = await service.performance(ws, win(30));
      const c = stats.cost;

      // billed + estimated = total, the average is over runs with a known cost only
      near(c.billed_usd, 0.65);
      near(c.estimated_usd, 0.15);
      near(c.total_usd, c.billed_usd + c.estimated_usd);
      near(c.avg_usd, 0.8 / 4);
      // run counts: with cost = billed + estimated; the source-not-recorded run is estimated and also counted apart
      expect(c).toMatchObject({ runs_with_cost: 4, runs_billed: 2, runs_estimated: 2, runs_source_unrecorded: 1, runs_without_cost: 2, basis: 'mixed' });
      expect(c.runs_with_cost).toBe(c.runs_billed + c.runs_estimated);
      expect(c.runs_source_unrecorded).toBeLessThanOrEqual(c.runs_estimated);
      // the flat fields of the Stats tab are the same numbers
      expect(stats.total_cost_usd).toBe(c.total_usd);
      expect(stats.avg_cost_usd).toBe(c.avg_usd);
      // history shows the source of every run: provider / estimate as stored, "unrecorded" for a known cost without one, null for no cost
      expect(stats.run_history.map((r) => r.cost_source)).toEqual(['provider', 'provider', 'estimate', 'unrecorded', null, null]);
      // the table row of A carries the same summary
      expect(perf.agents.find((a) => a.agent_id === agentA)!.cost).toEqual(c);

      // every basis
      expect(perf.agents.find((a) => a.agent_id === agentB)!.cost).toMatchObject({ basis: 'billed', runs_billed: 1, runs_estimated: 0, estimated_usd: 0 });
      expect(perf.agents.find((a) => a.agent_id === estOnly)!.cost).toMatchObject({ basis: 'estimated', runs_billed: 0, runs_estimated: 1, billed_usd: 0 });
      expect(perf.agents.find((a) => a.agent_id === noCost)!.cost).toMatchObject({
        basis: 'none',
        total_usd: null,
        avg_usd: null,
        billed_usd: 0,
        estimated_usd: 0,
        runs_with_cost: 0,
        runs_without_cost: 1,
      });

      // workspace-wide: both breakdowns split billed / estimated the same way as the summary, slice by slice
      near(perf.cost.billed_usd, 0.65 + 0.5);
      near(perf.cost.estimated_usd, 0.15 + 0.2);
      for (const slices of [perf.cost_by_agent, perf.cost_by_model]) {
        near(sumOf(slices.map((s) => s.billed_usd)), perf.cost.billed_usd);
        near(sumOf(slices.map((s) => s.estimated_usd)), perf.cost.estimated_usd);
        for (const s of slices) near(s.usd, s.billed_usd + s.estimated_usd);
      }
    });

    it('runs without cost are counted in runs_without_cost and left out of totals, averages and breakdowns (APD-AC22)', async () => {
      const noCost = await tempAgent('No cost');
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 1, costSource: 'provider', ranAt: daysAgo(1) });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 3, costSource: 'provider', ranAt: daysAgo(2) });
      for (let i = 0; i < 3; i++) await addRun({ agentId: agentA, model: 'm-1', costUsd: null, ranAt: daysAgo(3 + i) });
      await addRun({ agentId: noCost, model: 'm-9', costUsd: null });

      const stats = await service.stats(ws, agentA, win(30));
      const perf = await service.performance(ws, win(30));

      // all 5 runs count as runs, 3 of them without cost
      expect(stats).toMatchObject({ runs: 5 });
      expect(stats.cost).toMatchObject({ runs_without_cost: 3, runs_with_cost: 2 });
      // the total is the known sum and the average is over the 2 known runs, not 5 (a $0 would give 0.8)
      near(stats.cost.total_usd, 4);
      near(stats.avg_cost_usd, 2);
      // the cost trend plots known costs only
      expect(stats.trend).toHaveLength(2);
      expect(stats.run_history.filter((r) => r.cost_usd === null).map((r) => r.cost_source)).toEqual([null, null, null]);

      // workspace-wide the unknown runs add up and appear in no slice
      expect(perf.cost.runs_without_cost).toBe(4);
      expect(perf.cost_unknown_runs).toBe(4);
      expect(perf.runs_total).toBe(6);
      near(perf.cost.total_usd, 4);
      expect(perf.cost_by_agent.map((c) => c.label)).toEqual(['Agent A']);
      expect(perf.cost_by_model.map((c) => c.label)).toEqual(['m-1']);
      // an agent with no known cost has a null total, not 0
      expect(perf.agents.find((a) => a.agent_id === noCost)!.cost).toMatchObject({ total_usd: null, runs_without_cost: 1 });
    });
  });
});
