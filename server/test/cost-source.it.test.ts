// Covers (real Postgres via Testcontainers; LLM and GitHub are doubles):
// - APD-AC20: a local review run stores agent_runs.cost_source = the source the provider seam reported ('estimate', then 'provider')
// - APD-AC20: a local run whose cost is unknown stores neither a cost nor a source
// - APD-AC20: a CI ingest stores the artifact's cost_source ('provider' / 'estimate'); an artifact without the field
//   (an older runner) stores none; an explicit null stores none; an unknown cost (cost_usd null) stores none even with a source
// - NFR Security: an artifact whose cost_source is not one of the enum values is rejected and stores nothing
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { CiResultArtifact, LLMProvider, StructuredRequest, WorkflowRunMeta } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { createZip } from '../src/modules/ci/domain/zip.js';
import { CiRepository } from '../src/modules/ci/repository.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  retries: 3,
   redisUrl: x,`;

/** One grounded finding (line 11 is in the diff), so the run finishes with a stored review. */
const REVIEW = {
  verdict: 'request_changes',
  summary: 'one issue',
  score: 50,
  findings: [
    {
      id: 'f1',
      severity: 'WARNING',
      category: 'bug',
      title: 'Retry count is unbounded elsewhere',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'r',
      confidence: 0.8,
      kind: 'finding',
    },
  ],
};

/** A provider whose model calls report no cost and no source (a model that is not priced). */
class UnpricedLlm implements LLMProvider {
  readonly id = 'openai' as const;
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    return {
      data: REVIEW as unknown as T,
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: null,
      costSource: null,
      raw: JSON.stringify(REVIEW),
      attempts: 1,
    };
  }
}

const SHA = 'a'.repeat(40);
const REPO = 'acme/cost-source';
const RUN_STARTED_AT = '2026-12-20T10:00:00.000Z';

type Outcome = CiResultArtifact['outcome'];

/** An artifact as the runner writes it; `outcome` overrides are merged in, `drop` removes keys from the outcome. */
function artifactJson(runId: number, over: Record<string, unknown> = {}, drop: string[] = []): string {
  const outcome: Record<string, unknown> = {
    status: 'succeeded',
    error_kind: null,
    posted_as: 'github_review',
    verdict: 'comment',
    fail_on: 'critical',
    gate_triggered: false,
    blockers: 0,
    findings_count: 0,
    critical: 0,
    warning: 0,
    suggestion: 0,
    findings: [],
    grounding: { kept: 0, dropped: 0 },
    tokens_in: 1200,
    tokens_out: 300,
    cost_usd: 0.03,
    duration_ms: 12_400,
    memory_pulled: [],
    log: [],
    ...over,
  } satisfies Partial<Record<keyof Outcome, unknown>>;
  for (const key of drop) delete outcome[key];
  return JSON.stringify({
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
      skills: [],
      model: 'm-1',
      provider: 'openrouter',
      runner_version: '1.0.0',
      dependencies: { reviewer_core: '0.4.0', node: '22.0.0' },
    },
    outcome,
  });
}

function runMeta(id: number): WorkflowRunMeta {
  return {
    id,
    run_attempt: 1,
    head_sha: SHA,
    event: 'pull_request',
    path: '.github/workflows/devdigest-review.yml',
    conclusion: 'success',
    repository_id: 42,
    head_repository_id: 42,
    pull_requests: [{ number: 9 }],
    html_url: `https://github.com/${REPO}/actions/runs/${id}`,
    run_started_at: RUN_STARTED_AT,
    display_title: 'A change',
  };
}

d('cost source of stored runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoSeq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /** Review a fresh PR with `llm` through the real route and executor; returns the stored agent run. */
  async function localRun(llm: LLMProvider) {
    const db = pg.handle.db;
    repoSeq += 1;
    const app = await buildApp({
      config: config(),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
    try {
      const [repo] = await db
        .insert(t.repos)
        .values({ workspaceId, owner: 'acme', name: `local-${repoSeq}`, fullName: `acme/local-${repoSeq}` })
        .returning();
      const [pr] = await db
        .insert(t.pullRequests)
        .values({ workspaceId, repoId: repo!.id, number: 100 + repoSeq, title: 'Add retries', author: 'x', branch: 'b', base: 'main', headSha: 'sha1', status: 'needs_review' })
        .returning();
      await db.insert(t.prFiles).values({
        prId: pr!.id,
        path: 'src/config.ts',
        additions: 1,
        deletions: 0,
        patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  retries: 3,\n   redisUrl: x,',
      });
      const agent = (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: `Cost agent ${repoSeq}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'review' },
        })
      ).json();
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
      expect(res.statusCode).toBe(200);
      const runs = await waitForPrRuns(db, pr!.id, { expected: 1 });
      expect(runs).toHaveLength(1);
      return runs[0]!;
    } finally {
      await app.close();
    }
  }

  it('a local review run stores the cost source the provider reported, or none for an unknown cost (APD-AC20)', async () => {
    const estimated = await localRun(new MockLLMProvider('openai', { structured: REVIEW, costSource: 'estimate' }));
    // contract: a price-book cost is stored as an estimate
    expect(estimated).toMatchObject({ status: 'done', costSource: 'estimate' });
    expect(estimated.costUsd).toEqual(expect.any(Number));

    const billed = await localRun(new MockLLMProvider('openai', { structured: REVIEW, costSource: 'provider' }));
    // contract: a charge the provider reported is stored as such
    expect(billed).toMatchObject({ status: 'done', costSource: 'provider' });
    expect(billed.costUsd).toEqual(expect.any(Number));

    const unknown = await localRun(new UnpricedLlm());
    // contract: no known cost means no source either, never an invented one
    expect(unknown).toMatchObject({ status: 'done', costUsd: null, costSource: null });
  });

  it('a CI ingest stores the artifact cost source; an artifact without the field stores none (APD-AC20)', async () => {
    const db = pg.handle.db;
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId, name: 'CI cost agent', provider: 'openrouter', model: 'm-1', systemPrompt: 'p' })
      .returning();
    await new CiRepository(db).upsertInstallation(workspaceId, {
      agent_id: agent!.id,
      repo: REPO,
      target_type: 'gha',
      status: 'active',
      manifest_path: '.devdigest/agents/ci-cost-agent.yaml',
      manifest_version: 1,
      ci_file_version: 'abcdef012345',
      setup_pr_url: null,
      setup_pr_number: null,
    });

    const artifacts = new Map<number, string>([
      [801, artifactJson(801, { cost_usd: 0.03, cost_source: 'provider' })],
      [802, artifactJson(802, { cost_usd: 0.04, cost_source: 'estimate' })],
      // an older runner: the field is absent
      [803, artifactJson(803, { cost_usd: 0.05 }, ['cost_source'])],
      // written but null
      [804, artifactJson(804, { cost_usd: 0.06, cost_source: null })],
      // an unknown cost cannot have a source, whatever the artifact claims
      [805, artifactJson(805, { cost_usd: null, cost_source: 'provider' })],
      // not one of the enum values: the whole artifact is refused
      [806, artifactJson(806, { cost_usd: 0.07, cost_source: 'free-text-from-an-attacker' })],
    ]);
    const zips = new Map([...artifacts].map(([id, json]) => [id, createZip([{ path: 'devdigest-result.json', contents: json }])]));
    const github = Object.assign(new MockGitHubClient(), {
      listWorkflowRuns: async () => [...artifacts.keys()].map(runMeta),
      listRunArtifacts: async (_repo: unknown, runId: number) => {
        const zip = zips.get(runId);
        return zip ? [{ id: runId, name: 'devdigest-result', size_in_bytes: zip.length, expired: false }] : [];
      },
      downloadArtifact: async (_repo: unknown, artifactId: number) => zips.get(artifactId)!,
      getPullRequestState: async () => 'merged' as const,
    });
    const app = await buildApp({ config: config(), db, overrides: { github } });
    try {
      const res = await app.inject({ method: 'POST', url: '/ci/refresh' });
      // five artifacts verified and stored, the one with a bad cost_source rejected
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ accepted: 5, skipped: { rejected: 1 } });
    } finally {
      await app.close();
    }

    const rows = await db
      .select({ githubRunId: t.ciRuns.githubRunId, costUsd: t.agentRuns.costUsd, costSource: t.agentRuns.costSource, source: t.agentRuns.source })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(eq(t.ciRuns.workspaceId, workspaceId));
    const byRun = new Map(rows.map((r) => [r.githubRunId, r]));

    // contract: the source is stored with a known cost, as the artifact states it
    expect(byRun.get(801)).toMatchObject({ source: 'ci', costUsd: 0.03, costSource: 'provider' });
    expect(byRun.get(802)).toMatchObject({ costUsd: 0.04, costSource: 'estimate' });
    // contract: a missing or null field means "not recorded", stored as null while the cost is kept
    expect(byRun.get(803)).toMatchObject({ costUsd: 0.05, costSource: null });
    expect(byRun.get(804)).toMatchObject({ costUsd: 0.06, costSource: null });
    // contract: an unknown cost stores no source
    expect(byRun.get(805)).toMatchObject({ costUsd: null, costSource: null });
    // contract: an invalid source stores nothing at all
    expect(byRun.has(806)).toBe(false);
    expect(rows).toHaveLength(5);
  });
});
