/**
 * CI routes over HTTP (fastify inject through buildApp) against real Postgres. GitHub is a mock; the runner bundle
 * is the real agent-runner/dist (the tests that need it are skipped on a checkout where it was never built).
 *
 * Covers: the CI module is registered and wired to the app container (every route answers, none 500s);
 * preview / open_pr / zip of POST /agents/:id/export-ci (CI-AC3, CI-AC5, CI-AC6); the second installation on a repo
 * is refused before any GitHub call (CI-AC7); GET /agents/:id/ci-installations in the contract shape (CI-AC22);
 * POST /ci/refresh ingests a verified run once (CI-AC17–19); GET /ci/runs with its filters (CI-AC20, CI-AC21).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { unzipSync } from 'fflate';
import type { FastifyInstance } from 'fastify';
import { CiExport, CiInstallation, CiRefreshResult, CiRun, type CiResultArtifact, type WorkflowRunMeta } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { CiRepository } from '../src/modules/ci/repository.js';
import { createZip } from '../src/modules/ci/domain/zip.js';
import { RUNNER_BUNDLE_DIR } from '../src/modules/ci/wiring.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const runnerBuilt = existsSync(join(RUNNER_BUNDLE_DIR, 'index.js'));
const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

const SHA = 'a'.repeat(40);
const REPO = 'acme/ci-routes';

/** A mock GitHub that also serves completed workflow runs with their result artifacts. */
function actionsGitHub() {
  const state = {
    runs: [] as WorkflowRunMeta[],
    zips: new Map<number, Buffer>(),
    prState: 'merged' as 'open' | 'closed' | 'merged',
  };
  const github = Object.assign(new MockGitHubClient(), {
    listWorkflowRuns: async () => state.runs,
    listRunArtifacts: async (_repo: unknown, runId: number) => {
      const zip = state.zips.get(runId);
      return zip ? [{ id: runId, name: 'devdigest-result', size_in_bytes: zip.length, expired: false }] : [];
    },
    downloadArtifact: async (_repo: unknown, artifactId: number) => state.zips.get(artifactId)!,
    getPullRequestState: async () => state.prState,
  });
  return { github, state };
}

function artifact(runId: number): CiResultArtifact {
  return {
    schema_version: 2,
    provenance: {
      ci_system: 'gha',
      repository_id: 42,
      repository: REPO,
      pr_number: 9,
      head_sha: SHA,
      config_sha: 'b'.repeat(40),
      run_id: runId,
      run_attempt: 1,
      agent: 'whatever the file says',
      manifest_version: 1,
      skills: ['sql-injection'],
      model: 'm-1',
      provider: 'openrouter',
      runner_version: '1.0.0',
      dependencies: { reviewer_core: '0.4.0', node: '22.0.0' },
    },
    outcome: {
      status: 'succeeded',
      error_kind: null,
      posted_as: 'github_review',
      verdict: 'request_changes',
      fail_on: 'critical',
      gate_triggered: true,
      blockers: 1,
      findings_count: 1,
      critical: 1,
      warning: 0,
      suggestion: 0,
      findings: [{ severity: 'CRITICAL', category: 'security', title: '<script>x</script>', file: 'a.ts', start_line: 1, end_line: 1 }],
      grounding: { kept: 1, dropped: 0 },
      tokens_in: 1200,
      tokens_out: 300,
      cost_usd: 0.03,
      duration_ms: 12_400,
      memory_pulled: [],
      log: [],
    },
  };
}

d('CI routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let github: ReturnType<typeof actionsGitHub>['github'];
  let actions: ReturnType<typeof actionsGitHub>['state'];
  let ws: string;
  let agentId: string;
  let otherAgentId: string;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [w] = await db.select().from(t.workspaces);
    ws = w!.id;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: 'ci-routes', fullName: REPO, defaultBranch: 'main' })
      .returning();
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId: ws, name: 'Route Agent', provider: 'openrouter', model: 'm-1', systemPrompt: 'p', ciFailOn: 'critical' })
      .returning();
    agentId = agent!.id;
    const [other] = await db
      .insert(t.agents)
      .values({ workspaceId: ws, name: 'Other Agent', provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
      .returning();
    otherAgentId = other!.id;
    const [skill] = await db
      .insert(t.skills)
      .values({ workspaceId: ws, name: 'SQL injection', description: 'd', type: 'security', source: 'manual', body: '# SQL' })
      .returning();
    await db.insert(t.agentSkills).values({ agentId, skillId: skill!.id, order: 0 });
    await db.insert(t.memory).values([
      { workspaceId: ws, repoId: repo!.id, scope: 'repo', kind: 'convention', content: 'use params' },
      { workspaceId: ws, repoId: null, scope: 'team', kind: 'fact', content: 'team only' },
    ]);

    ({ github, state: actions } = actionsGitHub());
    app = await buildApp({ config, db, overrides: { github } });
  });

  afterEach(async () => {
    github.committed = [];
    github.openedPrs = [];
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const exportCi = (id: string, body: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: `/agents/${id}/export-ci`, payload: { repo: REPO, ...body } });

  it('validates ids, bodies and filters at the edge with 422', async () => {
    // every CI route is registered and refuses malformed input before any service call
    for (const r of [
      { method: 'POST' as const, url: '/agents/nope/export-ci', payload: { repo: REPO } },
      { method: 'GET' as const, url: '/agents/nope/ci-installations' },
      { method: 'POST' as const, url: `/agents/${agentId}/export-ci`, payload: { repo: 'not a repo' } },
      { method: 'POST' as const, url: `/agents/${agentId}/export-ci`, payload: { repo: REPO, triggers: [] } },
      { method: 'GET' as const, url: '/ci/runs?status=running' },
      { method: 'GET' as const, url: '/ci/runs?days=14' },
      { method: 'GET' as const, url: '/ci/runs?limit=500' },
    ]) {
      const res = await app.inject(r);
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
  });

  it('preview of a repository that is not imported answers 404 repo_not_found', async () => {
    const res = await exportCi(agentId, { repo: 'acme/unknown', action: 'preview' });
    // the route reaches the service and the store (it used to 500 on an unwired module)
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('repo_not_found');
  });

  it.runIf(runnerBuilt)('preview lists the files with their contents and the real runner sizes (CI-AC3)', async () => {
    const res = await exportCi(agentId, { action: 'preview' });
    // a CiExport with no installation yet
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(CiExport.safeParse(body).success).toBe(true);
    expect(body.installation).toBeNull();
    // manifest, the linked skill, memory (repo entry only, no team entry), the runner and the workflow
    const paths: string[] = body.files.map((f: { path: string }) => f.path);
    expect(paths[0]).toBe('.devdigest/agents/route-agent.yaml');
    expect(paths).toContain('.devdigest/skills/sql-injection.md');
    expect(paths).toContain('.devdigest/runner/index.js');
    expect(paths.at(-1)).toBe('.github/workflows/devdigest-review.yml');
    const memory = body.files.find((f: { kind: string }) => f.kind === 'memory');
    expect(memory.contents.trim().split('\n').map((l: string) => JSON.parse(l).content)).toEqual(['use params']);
    // runner files show a real size and no content
    for (const f of body.files.filter((x: { kind: string }) => x.kind === 'runner')) {
      expect(f.contents).toBeNull();
      expect(f.size_bytes).toBeGreaterThan(0);
    }
  });

  it.runIf(runnerBuilt)('open_pr commits on devdigest/ci, opens the PR and records the installation (CI-AC5)', async () => {
    const res = await exportCi(agentId, { action: 'open_pr' });
    // one commit, one PR, the installation in the answer
    expect(res.statusCode).toBe(200);
    expect(github.committed).toHaveLength(1);
    expect(github.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'main', resetToBase: true });
    expect(res.json()).toMatchObject({
      pr_url: 'https://github.com/mock/mock/pull/1',
      installation: { agent_id: agentId, repo: REPO, status: 'pr_open', setup_pr_number: 1 },
    });

    // a zip export of the same agent and target is an update: the archive holds the preview paths
    const zip = await exportCi(agentId, { action: 'zip' });
    expect(zip.statusCode).toBe(200);
    expect(zip.headers['content-type']).toBe('application/zip');
    expect(zip.headers['content-disposition']).toBe('attachment; filename="devdigest-ci-route-agent.zip"');
    expect(Object.keys(unzipSync(zip.rawPayload))).toContain('.devdigest/runner/index.js');

    // back to a GitHub installation for the refresh test below
    await exportCi(agentId, { action: 'open_pr' });
  });

  it('refuses a second agent on the same repository with 409, before any GitHub call (CI-AC7)', async () => {
    if (!runnerBuilt) {
      // without a runner build the installation is recorded directly through the store
      await new CiRepository(pg.handle.db).upsertInstallation(ws, {
        agent_id: agentId,
        repo: REPO,
        target_type: 'gha',
        status: 'pr_open',
        manifest_path: '.devdigest/agents/route-agent.yaml',
        manifest_version: 1,
        ci_file_version: 'abcdef012345',
        setup_pr_url: 'https://github.com/mock/mock/pull/1',
        setup_pr_number: 1,
      });
    }
    const res = await exportCi(otherAgentId, { action: 'open_pr' });
    // the answer names the agent that already runs there; GitHub was not called
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'ci_repo_taken', details: { agent_name: 'Route Agent', target: 'gha' } });
    expect(res.json().error.message).toContain('"Route Agent"');
    expect(github.committed).toHaveLength(0);
    expect(github.openedPrs).toHaveLength(0);
  });

  it("lists the agent's installations in the contract shape (CI-AC22)", async () => {
    const res = await app.inject({ method: 'GET', url: `/agents/${agentId}/ci-installations` });
    // one installation with its derived fields
    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list).toHaveLength(1);
    expect(CiInstallation.safeParse(list[0]).success).toBe(true);
    expect(list[0]).toMatchObject({ agent_id: agentId, repo: REPO, target_type: 'gha', runs_ingested: true, update_available: false });
    // another agent has none
    expect((await app.inject({ method: 'GET', url: `/agents/${otherAgentId}/ci-installations` })).json()).toEqual([]);
  });

  it('refresh ingests a verified run once, activates the merged setup PR and serves it in CI Runs (CI-AC17–21)', async () => {
    const runId = 777;
    actions.runs = [
      {
        id: runId,
        run_attempt: 1,
        head_sha: SHA,
        event: 'pull_request',
        path: '.github/workflows/devdigest-review.yml',
        conclusion: 'failure',
        repository_id: 42,
        head_repository_id: 42,
        pull_requests: [{ number: 9 }],
        html_url: `https://github.com/${REPO}/actions/runs/${runId}`,
        run_started_at: new Date().toISOString(),
        display_title: 'Add a <b>risky</b> query',
      },
    ];
    actions.zips.set(runId, createZip([{ path: 'devdigest-result.json', contents: JSON.stringify(artifact(runId)) }]));

    const first = await app.inject({ method: 'POST', url: '/ci/refresh' });
    // one run accepted, nothing skipped
    expect(first.statusCode).toBe(200);
    expect(CiRefreshResult.safeParse(first.json()).success).toBe(true);
    expect(first.json()).toMatchObject({ accepted: 1, degraded: false });
    // a second refresh adds nothing
    expect((await app.inject({ method: 'POST', url: '/ci/refresh' })).json()).toMatchObject({ accepted: 0 });

    const runs = await app.inject({ method: 'GET', url: '/ci/runs?days=7' });
    // the run is listed with the agent, PR, verdict, cost, duration and the Actions link from GitHub
    expect(runs.statusCode).toBe(200);
    const [row] = runs.json();
    expect(CiRun.safeParse(row).success).toBe(true);
    expect(row).toMatchObject({
      agent_id: agentId,
      agent_name: 'Route Agent',
      repo: REPO,
      pr_number: 9,
      pr_title: 'Add a <b>risky</b> query',
      head_sha: SHA,
      status: 'succeeded',
      verdict: 'request_changes',
      gate_triggered: true,
      findings: { critical: 1, warning: 0, suggestion: 0 },
      cost_usd: 0.03,
      duration_s: 12,
      source: 'gha',
      actions_run_url: `https://github.com/${REPO}/actions/runs/${runId}`,
    });
    // the trace records the reviewed head SHA and the installation's agent
    const [trace] = await pg.handle.db.select().from(t.runTraces).where(eq(t.runTraces.runId, row.run_id));
    expect(trace!.trace).toMatchObject({ config: { source: 'ci', agent: 'Route Agent', commit_sha: SHA } });

    // filters are applied by the server
    const count = async (qs: string) => (await app.inject({ method: 'GET', url: `/ci/runs?${qs}` })).json().length;
    expect(await count(`agent=${agentId}&limit=20`)).toBe(1);
    expect(await count(`agent=${otherAgentId}`)).toBe(0);
    expect(await count('status=failed')).toBe(0);
    expect(await count('source=gha&status=succeeded')).toBe(1);
    expect(await count(`repo=${encodeURIComponent('acme/other')}`)).toBe(0);

    // the installation is active (setup PR merged) and shows its last run
    const [inst] = (await app.inject({ method: 'GET', url: `/agents/${agentId}/ci-installations` })).json();
    expect(inst).toMatchObject({ status: 'active', last_run: { status: 'succeeded' } });
  });
});
