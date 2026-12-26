// Covers (real Postgres via Testcontainers, fixed Date):
// - stats match SQL counts: accepted / dismissed / untriaged studio findings of the agent in the window (CI-AC26)
// - accept rate over those counts is accepted / (accepted + dismissed), null with no triaged finding (CI-AC26)
// - findings and runs outside the window, of another agent or another workspace are not counted
// - CI runs: their findings count in severity / category totals but never in the accept rate (Q5); their repository
//   and PR number come from ci_runs, cost and duration from agent_runs (CI-AC27, CI-AC29)
// - previous-period cost and accept rate; six weekly severity bars; top skills / memory from run traces (CI-AC27, 28);
//   memory is counted per entry id (an edited entry once, two entries with equal text twice)
// - runs split into local and CI; the newest 20 appear in the run history (CI-AC29, Q24)
// - an unknown agent or one from another workspace is refused
// - performance: cost by agent and by model excludes runs with unknown cost; unknown-cost runs are counted (CI-AC32)
// - performance: a deleted agent's cost shows up as its own "Deleted agent" slice and counts in totals (CI-AC32)
// - performance: task sets per agent include CI runs and feed the comparability check (CI-AC33)
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { AgentStatsRepository } from '../src/modules/agent-stats/repository.js';
import { AgentStatsService } from '../src/modules/agent-stats/service.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

// Fixed "now" (Sunday): only Date is faked, so the pg driver's real timers keep working.
const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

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

  const db = () => pg.handle.db;

  async function addReview(agentId: string, prId: string, createdAt: Date, workspaceId = ws) {
    const [r] = await db()
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind: 'review', createdAt })
      .returning();
    return r!.id;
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
    const mkAgent = async (workspaceId: string, name: string) => {
      const [a] = await db()
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
        .returning();
      return a!.id;
    };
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
  });

  afterEach(async () => {
    // resource cleanup: wipe what each test seeded (agents/repos/PRs are shared fixtures)
    await db().delete(t.findings);
    await db().delete(t.reviews);
    await db().delete(t.ciRuns);
    await db().delete(t.runTraces);
    await db().delete(t.agentRuns);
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

    const stats = await service.stats(ws, agentA, 30);

    const [sqlCounts] = (await db().execute(sql`
      select
        count(*) filter (where f.accepted_at is not null) as accepted,
        count(*) filter (where f.dismissed_at is not null and f.accepted_at is null) as dismissed,
        count(*) filter (where f.accepted_at is null and f.dismissed_at is null) as pending
      from findings f join reviews r on r.id = f.review_id
      where r.workspace_id = ${ws} and r.agent_id = ${agentA} and r.created_at >= '2026-11-21T00:00:00Z'::timestamptz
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
    expect((await service.stats(ws, agentA, 30)).accept_rate).toBeNull();
    // an agent with no findings at all behaves the same
    expect((await service.stats(ws, agentB, 30)).accept_rate).toBeNull();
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

    const stats = await service.stats(ws, agentA, 30);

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

  it('computes previous-period cost and accept rate and the weekly severity bars (CI-AC27, CI-AC28)', async () => {
    await addRun({ agentId: agentA, costUsd: 0.2, ranAt: daysAgo(2) });
    await addRun({ agentId: agentA, costUsd: 0.6, ranAt: daysAgo(40) }); // previous period
    await addRun({ agentId: agentA, costUsd: 9, ranAt: daysAgo(70) }); // older than both
    await addFindings(await addReview(agentA, pr1, daysAgo(40)), [
      { state: 'accepted' },
      { state: 'dismissed', severity: 'CRITICAL' },
    ]);
    await addFindings(await addReview(agentA, pr1, new Date('2026-12-14T00:00:00Z')), [
      { state: 'accepted', severity: 'CRITICAL' },
    ]);

    const stats = await service.stats(ws, agentA, 30);

    // previous period values feed the deltas instead of null
    expect(stats.avg_cost_usd).toBeCloseTo(0.2, 10);
    expect(stats.avg_cost_prev_usd).toBeCloseTo(0.6, 10);
    expect(stats.accept_rate_prev).toBe(0.5);
    // the Monday-start current week (w6) holds the current finding; w1 (from 2026-11-09) holds the older review's two
    expect(stats.findings_by_week[5]).toEqual({ label: 'w6', CRITICAL: 1, WARNING: 0, SUGGESTION: 0 });
    expect(stats.findings_by_week[0]).toEqual({ label: 'w1', CRITICAL: 1, WARNING: 1, SUGGESTION: 0 });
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

    const stats = await service.stats(ws, agentA, 30);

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

    const stats = await service.stats(ws, agentA, 30);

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

    const stats = await service.stats(ws, agentA, 30);

    // 22 local + 1 CI; the running one is not a run yet
    expect(stats).toMatchObject({ runs: 23, runs_local: 22, runs_ci: 1 });
    // history: 20 rows, newest first, the CI run on top
    expect(stats.run_history).toHaveLength(20);
    expect(stats.run_history[0]!.source).toBe('ci');
    expect(stats.run_history[1]).toMatchObject({ source: 'local', repo: 'acme/w', pr_number: 1 });
  });

  it('refuses an unknown agent and an agent of another workspace', async () => {
    // tenancy: another workspace's agent must look like it does not exist
    await expect(service.stats(ws, otherAgent, 30)).rejects.toThrow(/not found/i);
    await expect(service.stats(ws, '00000000-0000-0000-0000-000000000000', 30)).rejects.toThrow(/not found/i);
  });

  describe('performance', () => {
    it('cost by model excludes null-cost runs, which are counted as unknown instead of $0 (CI-AC32)', async () => {
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 1 });
      await addRun({ agentId: agentA, model: 'm-1', costUsd: 0.5 });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: 2 });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: null });
      await addRun({ agentId: agentB, model: 'm-2', costUsd: null });

      const perf = await service.performance(ws, 30);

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

      const perf = await service.performance(ws, 30);

      // agent_runs.agent_id was set null: local and CI spend stays visible as one slice
      expect(perf.cost_by_agent).toEqual([
        { label: 'Deleted agent', usd: 5 },
        { label: 'Agent A', usd: 2 },
      ]);
      // the deleted agent's runs count in the totals but have no row of their own
      expect(perf.runs_total).toBe(3);
      expect(perf.agents.map((a) => a.name)).not.toContain('Gone');
    });

    it('flags agents that reviewed different PRs as not comparable and counts the shared tasks (CI-AC33)', async () => {
      await addRun({ agentId: agentA, prId: pr1 });
      await addRun({ agentId: agentA, prId: pr2 });
      await addRun({ agentId: agentB, prId: pr2 });

      const perf = await service.performance(ws, 30);

      // A reviewed {1,2}, B reviewed {2}: not the same set, one shared task
      expect(perf).toMatchObject({ comparable: false, shared_task_count: 1 });
      expect(perf.agents.find((a) => a.agent_id === agentA)).toMatchObject({ runs: 2, runs_local: 2, task_count: 2 });
    });

    it('counts CI runs in the task sets, so a CI review of the same PR keeps agents comparable (CI-AC33)', async () => {
      await addRun({ agentId: agentA, prId: pr1 });
      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 1 });

      const perf = await service.performance(ws, 30);

      // A locally and B in CI both reviewed acme/w#1
      expect(perf).toMatchObject({ comparable: true, shared_task_count: 1 });
      expect(perf.agents.find((a) => a.agent_id === agentB)).toMatchObject({ runs: 1, runs_ci: 1, task_count: 1 });

      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 2 });
      const after = await service.performance(ws, 30);
      // B's second CI review is a task A did not review
      expect(after).toMatchObject({ comparable: false, shared_task_count: 1 });
    });

    it('computes each agent\'s accept rate from its own studio-triaged findings', async () => {
      await addFindings(await addReview(agentA, pr1, daysAgo(1)), [{ state: 'accepted' }, { state: 'dismissed' }, { state: 'dismissed' }, { state: 'dismissed' }]);
      await addCiRun({ agentId: agentB, repo: 'acme/w', pr: 1, findings: [{ severity: 'WARNING', category: 'bug' }] });
      const perf = await service.performance(ws, 30);
      const a = perf.agents.find((x) => x.agent_id === agentA)!;
      const b = perf.agents.find((x) => x.agent_id === agentB)!;
      // 1 of 4 triaged
      expect(a).toMatchObject({ accepted: 1, dismissed: 3, accept_rate: 0.25 });
      // B has only a CI finding: untriaged, so its rate is "—" (null), not 0
      expect(b).toMatchObject({ accept_rate: null, pending: 1 });
    });
  });
});
