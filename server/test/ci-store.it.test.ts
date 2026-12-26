// Covers:
// - findRepoByFullName is workspace-scoped and returns the default branch
// - memoryForExport: repo entries of the target repo + global entries, no team, no other repo or workspace (Q4, CI-AC15);
//   archived entries are never exported; learned entries keep their provenance sources (repo_id, severity, …)
// - installations: upsert inserts then updates one row per (workspace, repo); read back in the CiInstallation shape
//   with update_available, runs_ingested and last_run (scoped to the installation) (CI-AC22, CI-AC24)
// - one repository can be served by only one agent per workspace (CI-AC7)
// - ingest writes agent run (source ci, start time, cost, tokens, duration, model, provider), trace and ci run
//   (PR number, status, Actions link, installation) once; a second and a concurrent ingest add nothing (CI-AC18)
// - knownRunIds lists the ingested GitHub run ids of the workspace only
// - runs list: CiRun shape with agent name, newest first, ≤ 200, workspace-scoped under every filter;
//   days / agent / repo / status / source filters; a deleted agent shows as "—" (CI-AC20, CI-AC21)
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { CiRepository } from '../src/modules/ci/repository.js';
import type { IngestRecord } from '../src/modules/ci/domain/ingest-record.js';
import { CiRun, CiInstallation, CiMemoryEntry } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const SHA = 'a'.repeat(40);
const DAY = 86_400_000;

/** An ingest record as the refresh builds it; `over` patches the CI run and agent run parts. */
const record = (
  githubRunId: number,
  over: { ci?: Partial<IngestRecord['ciRun']>; run?: Partial<IngestRecord['agentRun']> } = {},
): IngestRecord => {
  const ranAt = over.ci?.ranAt ?? new Date('2026-12-19T10:00:00.000Z');
  return {
    agentRun: {
      status: 'done',
      ranAt,
      provider: 'openrouter',
      model: 'm-1',
      durationMs: 41_600,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.04,
      findingsCount: 3,
      blockers: 0,
      grounding: '3/3 passed',
      error: null,
      ...over.run,
    },
    runTrace: {
      config: { agent: 'Agent A', model: 'm-1', source: 'ci', commit_sha: SHA },
      stats: { duration_ms: 41_600, tokens_in: 100, tokens_out: 50, findings: 3, grounding: '3/3 passed', cost_usd: 0.04 },
      prompt_assembly: { system: '', user: '', skills: null },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: [],
    },
    ciRun: {
      githubRunId,
      runAttempt: 1,
      repo: 'acme/widgets',
      prNumber: 7,
      prTitle: 'Fix the thing',
      headSha: SHA,
      ranAt,
      status: 'succeeded',
      errorKind: null,
      verdict: 'comment',
      gateTriggered: false,
      critical: 0,
      warning: 1,
      suggestion: 2,
      findings: [],
      githubUrl: `https://github.com/acme/widgets/actions/runs/${githubRunId}`,
      ...over.ci,
    },
  };
};

d('CiRepository (Testcontainers pg)', () => {
  let pg: PgFixture;
  let store: CiRepository;
  let ws: string;
  let otherWs: string;
  let agentA: string;
  let agentB: string;
  let repoId: string;
  let otherRepoId: string;

  const db = () => pg.handle.db;
  const mkAgent = async (workspaceId: string, name: string) => {
    const [a] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
      .returning();
    return a!.id;
  };
  const installBase = (over: Record<string, unknown> = {}) => ({
    agent_id: agentA,
    repo: 'acme/widgets',
    target_type: 'gha' as const,
    status: 'pr_open' as const,
    manifest_path: '.devdigest/agents/a.yaml',
    manifest_version: 1,
    ci_file_version: 'abcdef012345',
    setup_pr_url: 'https://github.com/acme/widgets/pull/5',
    setup_pr_number: 5,
    ...over,
  });
  /** Ingest one run for a fresh installation of `agentId` on `repo`. */
  const ingestFor = async (agentId: string, githubRunId: number, over: Parameters<typeof record>[1] = {}, repo = 'acme/widgets') => {
    const inst = (await store.installationForRepo(ws, repo)) ?? {
      installation: await store.upsertInstallation(ws, installBase({ agent_id: agentId, repo })),
    };
    return store.ingestRun(ws, {
      agentId,
      installationId: inst.installation.id,
      record: record(githubRunId, { ...over, ci: { repo, ...over.ci } }),
    });
  };

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [w] = await db().select().from(t.workspaces);
    ws = w!.id;
    const [o] = await db().insert(t.workspaces).values({ name: 'other-ci' } as never).returning();
    otherWs = o!.id;
    agentA = await mkAgent(ws, 'Agent A');
    agentB = await mkAgent(ws, 'Agent B');
    const repos = await db()
      .insert(t.repos)
      .values([
        { workspaceId: ws, owner: 'acme', name: 'widgets', fullName: 'acme/widgets', defaultBranch: 'trunk' },
        { workspaceId: ws, owner: 'acme', name: 'gadgets', fullName: 'acme/gadgets' },
        { workspaceId: otherWs, owner: 'acme', name: 'secret', fullName: 'acme/secret' },
      ])
      .returning();
    repoId = repos[0]!.id;
    otherRepoId = repos[1]!.id;
    store = new CiRepository(db());
  });

  afterEach(async () => {
    // resource cleanup: remove everything the test created in the CI tables
    await db().delete(t.ciRuns);
    await db().delete(t.ciInstallations);
    await db().delete(t.agentRuns).where(eq(t.agentRuns.source, 'ci'));
    await db().delete(t.memory);
  });

  afterAll(async () => {
    await pg?.stop();
  });

  const count = async (table: any) => Number((await db().select({ n: sql<number>`count(*)` }).from(table))[0]!.n);

  it('finds an imported repo by full name inside its workspace only', async () => {
    // same name in another workspace must be invisible
    expect(await store.findRepoByFullName(ws, 'acme/widgets')).toMatchObject({ fullName: 'acme/widgets', defaultBranch: 'trunk' });
    expect(await store.findRepoByFullName(ws, 'acme/secret')).toBeNull();
    expect(await store.findRepoByFullName(otherWs, 'acme/widgets')).toBeNull();
  });

  it("exports the target repo's entries plus global ones, never team, other repos or workspaces (Q4, CI-AC15)", async () => {
    const at = (iso: string) => new Date(iso);
    await db()
      .insert(t.memory)
      .values([
        { workspaceId: ws, repoId, scope: 'repo', kind: 'convention', content: 'repo entry', confidence: 0.8, sources: [{ pr: 3, context: 'c' }], updatedAt: at('2026-12-02T00:00:00Z') },
        { workspaceId: ws, repoId: null, scope: 'global', kind: 'decision', content: 'g'.repeat(2500), confidence: 1.4, sources: [{ bad: true }], updatedAt: at('2026-12-03T00:00:00Z') },
        { workspaceId: ws, repoId: otherRepoId, scope: 'repo', kind: 'fact', content: 'other repo', updatedAt: at('2026-12-04T00:00:00Z') },
        { workspaceId: ws, repoId, scope: 'team', kind: 'preference', content: 'team entry', updatedAt: at('2026-12-05T00:00:00Z') },
        { workspaceId: otherWs, repoId: null, scope: 'global', kind: 'fact', content: 'other workspace', updatedAt: at('2026-12-06T00:00:00Z') },
      ]);

    const entries = await store.memoryForExport(ws, repoId);
    // exactly the target repo's entry and the workspace's global entry, newest first
    expect(entries.map((e) => e.content.slice(0, 10))).toEqual(['gggggggggg', 'repo entry']);
    // each line of memory.jsonl must satisfy the shared contract: long text is cut, odd values clamped/dropped
    for (const e of entries) expect(CiMemoryEntry.safeParse(e).success).toBe(true);
    expect(entries[0]).toMatchObject({ scope: 'global', confidence: 1, sources: [] });
    expect(entries[0]!.content).toHaveLength(2000);
    expect(entries[1]).toMatchObject({ scope: 'repo', kind: 'convention', confidence: 0.8, sources: [{ pr: 3, context: 'c' }] });
  });

  it('never exports archived entries, and maps entries learned by the multi-agent memory with full provenance', async () => {
    const at = (iso: string) => new Date(iso);
    const learned = {
      pr: 12,
      context: 'Learned from a dismissed finding',
      repo_id: repoId,
      finding_id: 'f-1',
      run_id: 'run-1',
      multi_run_id: 'mr-1',
      agent_id: agentA,
      agent_name: 'Agent A',
      decision: 'dismissed',
      file: 'src/a.ts',
      start_line: 4,
      end_line: 6,
      title: 'Use const',
      category: 'style',
      severity: 'SUGGESTION',
    } as const;
    const history = [{ action: 'created', at: '2026-12-01T00:00:00Z', by: 'u', reason: null, related_ids: [] }];
    await db()
      .insert(t.memory)
      .values([
        { workspaceId: ws, repoId, scope: 'repo', kind: 'learning', content: 'active learned', confidence: 0.6, sources: [learned], state: 'active', history, findingId: '00000000-0000-4000-8000-0000000000f1', lastUsedAt: at('2026-12-07T00:00:00Z'), updatedAt: at('2026-12-02T00:00:00Z') },
        { workspaceId: ws, repoId, scope: 'repo', kind: 'learning', content: 'archived repo entry', state: 'archived', history, updatedAt: at('2026-12-05T00:00:00Z') },
        { workspaceId: ws, repoId: null, scope: 'global', kind: 'decision', content: 'archived global entry', state: 'archived', updatedAt: at('2026-12-06T00:00:00Z') },
        { workspaceId: ws, repoId: null, scope: 'global', kind: 'convention', content: 'active global', confidence: 0.9, sources: [{ ...learned, repo_id: otherRepoId }], updatedAt: at('2026-12-03T00:00:00Z') },
      ]);

    const entries = await store.memoryForExport(ws, repoId);

    // archived entries (repo or global) are left out; the active repo + global entries stay, newest first
    expect(entries.map((e) => e.content)).toEqual(['active global', 'active learned']);
    // every line still satisfies the shared contract, with the new provenance fields kept and state/history not exported
    for (const e of entries) expect(CiMemoryEntry.safeParse(e).success).toBe(true);
    expect(entries[1]).toEqual({
      id: expect.any(String),
      scope: 'repo',
      kind: 'learning',
      content: 'active learned',
      confidence: 0.6,
      sources: [learned],
      updated_at: '2026-12-02T00:00:00.000Z',
    });
    // the global entry keeps the repository it was learned in, so the export can tell it is foreign
    expect(entries[0]!.sources[0]).toMatchObject({ repo_id: otherRepoId, severity: 'SUGGESTION' });
  });

  it('upserts one installation per (workspace, repo) and returns it in the CiInstallation shape', async () => {
    const created = await store.upsertInstallation(ws, installBase());
    await store.upsertInstallation(ws, installBase({ manifest_version: 2, status: 'active' }));

    // re-exporting updates the same row instead of adding one
    expect(await count(t.ciInstallations)).toBe(1);
    expect(CiInstallation.safeParse(created).success).toBe(true);
    const [listed] = await store.listInstallations(ws, agentA);
    // every contract field is read from the camelCase row
    expect(listed).toMatchObject({
      id: created.id,
      agent_id: agentA,
      repo: 'acme/widgets',
      target_type: 'gha',
      status: 'active',
      manifest_path: '.devdigest/agents/a.yaml',
      manifest_version: 2,
      ci_file_version: 'abcdef012345',
      setup_pr_url: 'https://github.com/acme/widgets/pull/5',
      setup_pr_number: 5,
      runs_ingested: true,
      update_available: false,
      last_run: null,
    });
    // reads are scoped by workspace and agent
    expect(await store.installationForRepo(otherWs, 'acme/widgets')).toBeNull();
    expect(await store.listInstallations(ws, agentB)).toHaveLength(0);
  });

  it('marks update_available when the agent config moved past the manifest, and runs_ingested for gha only (CI-AC22, CI-AC24)', async () => {
    await store.upsertInstallation(ws, installBase({ manifest_version: 1 }));
    await store.upsertInstallation(ws, installBase({ agent_id: agentA, repo: 'acme/gadgets', target_type: 'circle', status: 'manual' }));
    await db().update(t.agents).set({ version: 2 }).where(eq(t.agents.id, agentA));
    try {
      const rows = await store.listInstallations(ws, agentA);
      // agent version 2 > exported manifest 1 → an update is available; only GitHub Actions runs come back
      expect(rows.map((r) => [r.repo, r.update_available, r.runs_ingested])).toEqual([
        ['acme/widgets', true, true],
        ['acme/gadgets', true, false],
      ]);
    } finally {
      await db().update(t.agents).set({ version: 1 }).where(eq(t.agents.id, agentA));
    }
  });

  it('refuses a second agent installing the same repository in a workspace (CI-AC7)', async () => {
    await store.upsertInstallation(ws, installBase());
    // one agent per repository: the second claim is refused, not silently double-installed or overwritten
    await expect(store.upsertInstallation(ws, installBase({ agent_id: agentB }))).rejects.toMatchObject({
      code: 'ci_repo_taken',
      statusCode: 409,
    });
    expect(await count(t.ciInstallations)).toBe(1);
    // the installation still belongs to the first agent, and its agent name is known
    expect(await store.installationForRepo(ws, 'acme/widgets')).toMatchObject({
      agentName: 'Agent A',
      installation: { agent_id: agentA },
    });
  });

  it('updateInstallationStatus changes only an installation of the workspace', async () => {
    const inst = await store.upsertInstallation(ws, installBase());
    await store.updateInstallationStatus(otherWs, inst.id, 'active');
    // another workspace cannot touch it
    expect((await store.installationForRepo(ws, 'acme/widgets'))!.installation.status).toBe('pr_open');
    await store.updateInstallationStatus(ws, inst.id, 'pr_closed');
    expect((await store.installationForRepo(ws, 'acme/widgets'))!.installation.status).toBe('pr_closed');
  });

  it('ingest writes agent run, trace and ci run once with every field; a second ingest adds nothing (CI-AC18)', async () => {
    const inst = await store.upsertInstallation(ws, installBase());
    const first = await store.ingestRun(ws, { agentId: agentA, installationId: inst.id, record: record(5001) });
    // the run is stored
    expect(first).toBe('inserted');

    // the agent run is a CI run with the workflow start time and its cost, tokens, duration, model and provider
    const runs = await db().select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      agentId: agentA,
      workspaceId: ws,
      prId: null,
      status: 'done',
      ranAt: new Date('2026-12-19T10:00:00.000Z'),
      provider: 'openrouter',
      model: 'm-1',
      durationMs: 41_600,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.04,
      findingsCount: 3,
      grounding: '3/3 passed',
    });
    // the trace is the one built at ingest
    const [trace] = await db().select().from(t.runTraces).where(eq(t.runTraces.runId, runs[0]!.id));
    expect(trace!.trace).toMatchObject({ config: { source: 'ci', commit_sha: SHA } });
    // the CI details: PR number, start time, status, link, installation
    const ci = await db().select().from(t.ciRuns);
    expect(ci).toHaveLength(1);
    expect(ci[0]).toMatchObject({
      agentRunId: runs[0]!.id,
      ciInstallationId: inst.id,
      githubRunId: 5001,
      prNumber: 7,
      headSha: SHA,
      ranAt: new Date('2026-12-19T10:00:00.000Z'),
      status: 'succeeded',
      githubUrl: 'https://github.com/acme/widgets/actions/runs/5001',
      warning: 1,
      suggestion: 2,
    });

    // refreshing again with the same GitHub run reports a duplicate and leaves the row counts unchanged
    expect(await store.ingestRun(ws, { agentId: agentA, installationId: inst.id, record: record(5001) })).toBe('duplicate');
    expect(await count(t.ciRuns)).toBe(1);
    expect(await count(t.runTraces)).toBe(1);
    expect(await db().select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'))).toHaveLength(1);
  });

  it('a concurrent ingest of the same run adds one row set only (CI-AC18)', async () => {
    const inst = await store.upsertInstallation(ws, installBase());
    const results = await Promise.all([
      store.ingestRun(ws, { agentId: agentA, installationId: inst.id, record: record(5002) }),
      store.ingestRun(ws, { agentId: agentA, installationId: inst.id, record: record(5002) }),
    ]);
    // exactly one wins, the other reports a duplicate; no orphan agent_runs / traces remain from the loser
    expect([...results].sort()).toEqual(['duplicate', 'inserted']);
    expect(await count(t.ciRuns)).toBe(1);
    expect(await count(t.runTraces)).toBe(1);
    expect(await db().select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'))).toHaveLength(1);
  });

  it('knownRunIds returns the GitHub run ids of this workspace only', async () => {
    await ingestFor(agentA, 5003);
    // the refresh skips these without any GitHub call
    expect([...(await store.knownRunIds(ws))]).toEqual([5003]);
    expect((await store.knownRunIds(otherWs)).size).toBe(0);
  });

  it("last_run is the installation's own newest run, not the workspace's (CI-AC22)", async () => {
    await ingestFor(agentB, 6001, { ci: { ranAt: new Date('2026-12-10T00:00:00Z'), status: 'succeeded' } }, 'acme/gadgets');
    await ingestFor(agentB, 6002, { ci: { ranAt: new Date('2026-12-12T00:00:00Z'), status: 'failed' } }, 'acme/gadgets');
    await store.upsertInstallation(ws, installBase());

    // agent A's installation has no runs even though the workspace has newer ones
    expect((await store.listInstallations(ws, agentA))[0]!.last_run).toBeNull();
    // agent B's installation shows its newest run
    expect((await store.listInstallations(ws, agentB))[0]!.last_run).toEqual({ status: 'failed', ran_at: '2026-12-12T00:00:00.000Z' });
  });

  describe('runs list', () => {
    it('returns rows that satisfy the CiRun contract with the agent name, duration and cost (CI-AC20)', async () => {
      await ingestFor(agentA, 21);
      const [row] = await store.listRuns(ws);
      // every field CI Runs shows comes from the joined agent run and CI row
      expect(CiRun.safeParse(row).success).toBe(true);
      expect(row).toMatchObject({
        agent_id: agentA,
        agent_name: 'Agent A',
        repo: 'acme/widgets',
        pr_number: 7,
        pr_title: 'Fix the thing',
        ran_at: '2026-12-19T10:00:00.000Z',
        duration_s: 42,
        status: 'succeeded',
        verdict: 'comment',
        findings: { critical: 0, warning: 1, suggestion: 2 },
        findings_count: 3,
        cost_usd: 0.04,
        source: 'gha',
        actions_run_url: 'https://github.com/acme/widgets/actions/runs/21',
      });
    });

    it('is workspace-scoped, newest first and capped at 200 (CI-AC20)', async () => {
      await ingestFor(agentA, 1, { ci: { ranAt: new Date('2026-12-10T00:00:00.000Z') } });
      await ingestFor(agentA, 2, { ci: { ranAt: new Date('2026-12-18T00:00:00.000Z') } });
      const otherAgent = await mkAgent(otherWs, 'Other');
      await store.ingestRun(otherWs, { agentId: otherAgent, installationId: (await store.upsertInstallation(otherWs, installBase({ agent_id: otherAgent }))).id, record: record(3) });

      const rows = await store.listRuns(ws);
      // only this workspace's runs, most recent first
      expect(rows.map((r) => r.ran_at)).toEqual(['2026-12-18T00:00:00.000Z', '2026-12-10T00:00:00.000Z']);
      expect(await store.listRuns(ws, { limit: 1 })).toHaveLength(1);
      // a caller cannot ask for more than 200
      expect(await store.listRuns(ws, { limit: 10_000 })).toHaveLength(2);
    });

    it('filters by days using the workflow run start time (CI-AC21)', async () => {
      // the days filter compares with the real clock, so the runs are placed relative to it
      await ingestFor(agentA, 13, { ci: { ranAt: new Date(Date.now() - 2 * DAY) } });
      await ingestFor(agentA, 14, { ci: { ranAt: new Date(Date.now() - 40 * DAY) } });
      // 7 days holds the recent run only, 90 days both
      expect(await store.listRuns(ws, { days: 7 })).toHaveLength(1);
      expect(await store.listRuns(ws, { days: 30 })).toHaveLength(1);
      expect(await store.listRuns(ws, { days: 90 })).toHaveLength(2);
    });

    it('filters by agent, repo, status and source, all combined with the workspace (CI-AC21)', async () => {
      await ingestFor(agentA, 31, { ci: { status: 'succeeded' } });
      await ingestFor(agentB, 32, { ci: { status: 'failed' } }, 'acme/gadgets');
      // another workspace with the same repository name must never leak through a filter
      const otherAgent = await mkAgent(otherWs, 'Other');
      await store.ingestRun(otherWs, {
        agentId: otherAgent,
        installationId: (await store.upsertInstallation(otherWs, installBase({ agent_id: otherAgent }))).id,
        record: record(33),
      });

      const ids = async (filter: Parameters<CiRepository['listRuns']>[1]) =>
        (await store.listRuns(ws, filter)).map((r) => r.actions_run_url.split('/').pop());
      // each filter narrows the workspace's runs
      expect(await ids({ agentId: agentA })).toEqual(['31']);
      expect(await ids({ agentId: agentB })).toEqual(['32']);
      expect(await ids({ repo: 'acme/widgets' })).toEqual(['31']);
      expect(await ids({ status: 'failed' })).toEqual(['32']);
      expect((await ids({ source: 'gha' })).sort()).toEqual(['31', '32']);
      // filters combine with AND, and the workspace predicate is kept under all of them
      expect(await ids({ days: 90, repo: 'acme/widgets', status: 'succeeded', source: 'gha', agentId: agentA })).toEqual(['31']);
      expect(await ids({ repo: 'acme/widgets', status: 'failed' })).toEqual([]);
      expect(await ids({ agentId: agentB, repo: 'acme/widgets' })).toEqual([]);
    });

    it('keeps the runs of a deleted agent, shown as "—" (CI-AC32 edge case)', async () => {
      const gone = await mkAgent(ws, 'Gone Agent');
      await ingestFor(gone, 41, {}, 'acme/gadgets');
      await db().delete(t.agents).where(eq(t.agents.id, gone));

      const [row] = await store.listRuns(ws);
      // the installation is removed with the agent, the CI run stays
      expect(await store.installationForRepo(ws, 'acme/gadgets')).toBeNull();
      expect(row).toMatchObject({ agent_id: null, agent_name: '—', repo: 'acme/gadgets' });
      expect(CiRun.safeParse(row).success).toBe(true);
    });
  });
});
