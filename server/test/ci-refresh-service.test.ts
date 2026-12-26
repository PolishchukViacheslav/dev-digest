// Covers:
// - a verified artifact is ingested once and counted as accepted (CI-AC18)
// - already-ingested runs, non-gha installations and runs without success/failure conclusion are skipped
// - a tampered SHA is rejected and logged with reason=sha_mismatch (CI-AC17)
// - skipped runs are counted per reason: rejected, artifact_missing, artifact_expired (CI-AC19)
// - GitHub down while listing runs or artifacts marks the result degraded (CI-AC19)
// - the setup-PR status follows the PR while it is open: merged → active, closed → pr_closed (CI-AC19)
// - the stored run carries the installation's agent name, installation id and the reviewed head SHA (CI-AC18)
// - per-run GitHub errors are counted under github_error; a missing token degrades instead of throwing
// - concurrent refreshes of one workspace are coalesced into one GitHub pass
// - a store that reports a duplicate adds nothing (idempotent refresh, CI-AC18)
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CiRefreshResult, type CiInstallation, type CiResultArtifact, type WorkflowRunMeta } from '@devdigest/shared';
import { CiRefreshService } from '../src/modules/ci/application/refresh.service.js';
import { createZip } from '../src/modules/ci/domain/zip.js';
import type { CiStore, CiLogger, CiGitHub, CiRepoInstallation } from '../src/modules/ci/ports.js';
import type { IngestRecord } from '../src/modules/ci/domain/ingest-record.js';

const WS = 'ws-1';
const SHA = 'a'.repeat(40);
const REPO = 'acme/widgets';

function installation(over: Partial<CiInstallation> = {}): CiInstallation {
  return {
    id: 'inst-1',
    agent_id: 'agent-1',
    repo: REPO,
    target_type: 'gha',
    status: 'pr_open',
    manifest_path: '.devdigest/agents/a.yaml',
    manifest_version: 1,
    ci_file_version: 'abcdef012345',
    setup_pr_url: 'https://github.com/acme/widgets/pull/5',
    setup_pr_number: 5,
    update_available: false,
    runs_ingested: true,
    installed_at: '2026-12-01T00:00:00.000Z',
    last_run: null,
    ...over,
  };
}

function runMeta(id: number, over: Partial<WorkflowRunMeta> = {}): WorkflowRunMeta {
  return {
    id,
    run_attempt: 1,
    head_sha: SHA,
    event: 'pull_request',
    path: '.github/workflows/devdigest-review.yml',
    conclusion: 'success',
    repository_id: 42,
    head_repository_id: 42,
    pull_requests: [{ number: 7 }],
    html_url: `https://github.com/acme/widgets/actions/runs/${id}`,
    run_started_at: '2026-12-20T10:00:00.000Z',
    display_title: 'Fix the thing',
    ...over,
  };
}

function artifactFor(runId: number, over: Record<string, unknown> = {}): CiResultArtifact {
  const provenance = {
    ci_system: 'gha' as const,
    repository_id: 42,
    repository: REPO,
    pr_number: 7,
    head_sha: SHA,
    config_sha: 'b'.repeat(40),
    run_id: runId,
    run_attempt: 1,
    agent: 'Security Agent',
    manifest_version: 1,
    skills: [],
    model: 'm-1',
    provider: 'openrouter',
    runner_version: '1.0.0',
    dependencies: { reviewer_core: '0.4.0', node: '22.0.0' },
    ...over,
  };
  return {
    schema_version: 2,
    provenance,
    outcome: {
      status: 'succeeded',
      error_kind: null,
      posted_as: 'github_review',
      verdict: 'comment',
      fail_on: 'critical',
      gate_triggered: false,
      blockers: 0,
      findings_count: 1,
      critical: 0,
      warning: 1,
      suggestion: 0,
      findings: [{ severity: 'WARNING', category: 'bug', title: 't', file: 'a.ts', start_line: 1, end_line: 1 }],
      grounding: { kept: 1, dropped: 0 },
      tokens_in: 10,
      tokens_out: 5,
      cost_usd: 0.01,
      duration_ms: 1000,
      memory_pulled: [],
      log: [],
    },
  };
}

const zipOf = (artifact: unknown) =>
  createZip([{ path: 'devdigest-result.json', contents: JSON.stringify(artifact) }]);

// ---------------------------------------------------------------- fakes
class FakeStore {
  installs: CiInstallation[] = [installation()];
  known = new Set<number>();
  ingested: Array<{ githubRunId: number; agentId: string; repo: string }> = [];
  records: Array<{ installationId: string; record: IngestRecord }> = [];
  statusUpdates: Array<{ id: string; status: string }> = [];
  /** run ids the store treats as already present (simulates a concurrent refresh winning the insert) */
  duplicates = new Set<number>();

  async knownRunIds() {
    return new Set(this.known);
  }
  async listAllInstallations(): Promise<CiRepoInstallation[]> {
    return this.installs.map((installation) => ({ installation, agentName: 'Security Agent' }));
  }
  async updateInstallationStatus(_ws: string, id: string, status: string) {
    this.statusUpdates.push({ id, status });
  }
  async ingestRun(_ws: string, input: { agentId: string; installationId: string; record: IngestRecord }) {
    const { githubRunId, repo } = input.record.ciRun;
    if (this.duplicates.has(githubRunId) || this.known.has(githubRunId)) return 'duplicate' as const;
    this.known.add(githubRunId);
    this.ingested.push({ githubRunId, agentId: input.agentId, repo });
    this.records.push({ installationId: input.installationId, record: input.record });
    return 'inserted' as const;
  }
}

class FakeGitHub {
  runs: WorkflowRunMeta[] = [];
  artifacts = new Map<number, Array<{ id: number; name: string; size_in_bytes: number; expired: boolean }>>();
  zips = new Map<number, Buffer>();
  prState: 'open' | 'closed' | 'merged' = 'open';
  listRunsError: Error | null = null;
  listArtifactsError: Error | null = null;
  listRunsCalls = 0;

  async getPullRequestState() {
    return this.prState;
  }
  async listWorkflowRuns() {
    this.listRunsCalls += 1;
    // yield once so overlapping refresh() calls genuinely overlap
    await Promise.resolve();
    if (this.listRunsError) throw this.listRunsError;
    return this.runs;
  }
  async listRunArtifacts(_repo: unknown, runId: number) {
    if (this.listArtifactsError) throw this.listArtifactsError;
    return this.artifacts.get(runId) ?? [];
  }
  async downloadArtifact(_repo: unknown, artifactId: number) {
    const z = this.zips.get(artifactId);
    if (!z) throw new Error('download failed');
    return z;
  }
  /** register a run with a result artifact (id = run id) */
  addRun(run: WorkflowRunMeta, artifact: unknown, over: { expired?: boolean } = {}) {
    this.runs.push(run);
    this.artifacts.set(run.id, [{ id: run.id, name: 'devdigest-result', size_in_bytes: 100, expired: over.expired ?? false }]);
    this.zips.set(run.id, zipOf(artifact));
  }
}

describe('CiRefreshService', () => {
  let store: FakeStore;
  let github: FakeGitHub;
  let logger: CiLogger & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  let service: CiRefreshService;

  beforeEach(() => {
    store = new FakeStore();
    github = new FakeGitHub();
    logger = { info: vi.fn(), warn: vi.fn() };
    service = new CiRefreshService({ store: store as unknown as CiStore, github: () => github as unknown as CiGitHub, logger });
  });

  it('ingests a verified run once and a second refresh adds nothing (CI-AC18)', async () => {
    github.addRun(runMeta(1001), artifactFor(1001));

    const first = await service.refresh(WS);
    // the response is a valid CiRefreshResult with one accepted run and no skips
    expect(CiRefreshResult.safeParse(first).success).toBe(true);
    expect(first).toMatchObject({ accepted: 1, degraded: false, skipped: { rejected: 0, artifact_missing: 0, artifact_expired: 0, github_error: 0 } });
    expect(store.ingested).toEqual([{ githubRunId: 1001, agentId: 'agent-1', repo: REPO }]);

    // refreshing again must not create a second row
    const second = await service.refresh(WS);
    expect(second.accepted).toBe(0);
    expect(store.ingested).toHaveLength(1);
  });

  it('counts nothing as accepted when the store reports a duplicate', async () => {
    github.addRun(runMeta(1002), artifactFor(1002));
    store.duplicates.add(1002);
    // a concurrent refresh already wrote this run: this one adds nothing
    expect((await service.refresh(WS)).accepted).toBe(0);
    expect(store.ingested).toHaveLength(0);
  });

  it('tampered SHA is rejected and logged with reason=sha_mismatch (CI-AC17)', async () => {
    github.addRun(runMeta(1003), artifactFor(1003, { head_sha: 'c'.repeat(40) }));

    const result = await service.refresh(WS);

    // a forged artifact is never stored, is counted, and the log says why
    expect(store.ingested).toHaveLength(0);
    expect(result).toMatchObject({ accepted: 0, skipped: { rejected: 1 } });
    expect(logger.info).toHaveBeenCalledWith('ci.refresh.reject', expect.objectContaining({ run_id: 1003, reason: 'sha_mismatch' }));
  });

  it('counts skipped runs per reason (CI-AC19)', async () => {
    github.addRun(runMeta(1), artifactFor(1)); // accepted
    github.addRun(runMeta(2), artifactFor(2, { pr_number: 99 })); // rejected: pr_mismatch
    github.addRun(runMeta(3), artifactFor(3, { head_sha: 'd'.repeat(40) })); // rejected: sha_mismatch
    github.addRun(runMeta(4), artifactFor(4), { expired: true }); // expired
    github.runs.push(runMeta(5)); // no artifact at all
    // an artifact that is not a zip
    github.runs.push(runMeta(6));
    github.artifacts.set(6, [{ id: 6, name: 'devdigest-result', size_in_bytes: 5, expired: false }]);
    github.zips.set(6, Buffer.from('not a zip'));

    const result = await service.refresh(WS);

    expect(result.accepted).toBe(1);
    expect(result.skipped).toMatchObject({ rejected: 3, artifact_missing: 1, artifact_expired: 1 });
    expect(result.degraded).toBe(false);
  });

  it('does not ingest runs that are already known, still running, or belong to non-GHA installations', async () => {
    store.known.add(10);
    github.addRun(runMeta(10), artifactFor(10)); // known
    github.addRun(runMeta(11, { conclusion: 'cancelled' }), artifactFor(11)); // not success/failure
    store.installs = [installation(), installation({ id: 'inst-2', repo: 'acme/other', target_type: 'circle' })];

    const result = await service.refresh(WS);

    // neither run is ingested, and the circle installation triggers no GitHub run listing
    expect(result.accepted).toBe(0);
    expect(store.ingested).toHaveLength(0);
    expect(github.listRunsCalls).toBe(1);
  });

  it('reports GitHub down while listing runs as degraded with a message (CI-AC19)', async () => {
    github.listRunsError = new Error('503 Service Unavailable');

    const result = await service.refresh(WS);

    // the refresh must not throw; the caller shows a notice and keeps stored rows
    expect(result.degraded).toBe(true);
    expect(result.message).toEqual(expect.stringContaining('503'));
    expect(result.skipped.github_error).toBe(1);
    expect(result.accepted).toBe(0);
  });

  it('reports GitHub failing while listing artifacts as degraded (CI-AC19)', async () => {
    github.addRun(runMeta(20), artifactFor(20));
    github.listArtifactsError = new Error('boom');

    const result = await service.refresh(WS);

    // the run is counted under github_error and the notice says what failed
    expect(result.degraded).toBe(true);
    expect(result.accepted).toBe(0);
    expect(result.skipped.github_error).toBe(1);
    expect(result.message).toContain('boom');
  });

  it('degrades instead of throwing when no GitHub token is configured (CI-AC19)', async () => {
    const noToken = new CiRefreshService({
      store: store as unknown as CiStore,
      github: () => Promise.reject(new Error('GITHUB_TOKEN is not configured')),
      logger,
    });
    const result = await noToken.refresh(WS);
    // stored rows stay; the caller shows the notice
    expect(result).toMatchObject({ accepted: 0, degraded: true, message: expect.stringContaining('GITHUB_TOKEN') });
  });

  it('marks the installation active once its setup PR is merged (CI-AC19)', async () => {
    github.prState = 'merged';
    await service.refresh(WS);
    // a merged setup PR means the workflow is live
    expect(store.statusUpdates).toEqual([{ id: 'inst-1', status: 'active' }]);
  });

  it('reads the setup PR only while it is open', async () => {
    store.installs = [installation({ status: 'active' }), installation({ id: 'inst-2', repo: 'acme/manual', status: 'manual', setup_pr_number: null })];
    const spy = vi.spyOn(github, 'getPullRequestState');
    await service.refresh(WS);
    // an active or manual installation costs no PR call and keeps its status
    expect(spy).not.toHaveBeenCalled();
    expect(store.statusUpdates).toEqual([]);
  });

  it('leaves the status alone while the setup PR is open', async () => {
    github.prState = 'open';
    await service.refresh(WS);
    expect(store.statusUpdates).toEqual([]);
  });

  it('marks the installation pr_closed when its setup PR is closed without merging (CI-AC19)', async () => {
    github.prState = 'closed';
    await service.refresh(WS);
    // a closed, unmerged setup PR never put the workflow on the default branch
    expect(store.statusUpdates).toEqual([{ id: 'inst-1', status: 'pr_closed' }]);
  });

  it('coalesces overlapping refreshes of one workspace into a single GitHub pass', async () => {
    github.addRun(runMeta(30), artifactFor(30));

    const [a, b] = await Promise.all([service.refresh(WS), service.refresh(WS)]);

    // both callers get the same result and GitHub is asked once
    expect(a).toBe(b);
    expect(github.listRunsCalls).toBe(1);
    expect(store.ingested).toHaveLength(1);
  });

  it('returns an empty result when the workspace has no installations', async () => {
    store.installs = [];
    expect(await service.refresh(WS)).toMatchObject({ accepted: 0, degraded: false, message: null });
    expect(github.listRunsCalls).toBe(0);
  });

  it("stores the run under the installation with the installation agent's name and the reviewed head SHA (CI-AC18)", async () => {
    github.addRun(runMeta(40), artifactFor(40, { agent: 'Old Name' }));
    await service.refresh(WS);

    const [stored] = store.records;
    // the run belongs to the installation (scopes its last run) and to the installed agent
    expect(stored!.installationId).toBe('inst-1');
    expect(stored!.record.runTrace.config).toMatchObject({ agent: 'Security Agent', commit_sha: SHA, config_sha: 'b'.repeat(40) });
    // PR number, start time, cost and the GitHub link reach the store
    expect(stored!.record.ciRun).toMatchObject({
      prNumber: 7,
      ranAt: new Date('2026-12-20T10:00:00.000Z'),
      githubUrl: 'https://github.com/acme/widgets/actions/runs/40',
      status: 'succeeded',
    });
    expect(stored!.record.agentRun).toMatchObject({ costUsd: 0.01, tokensIn: 10, tokensOut: 5, durationMs: 1000 });
  });

  it('logs one summary line with the counts and the GitHub call count, without artifact content', async () => {
    github.addRun(runMeta(50), artifactFor(50));
    await service.refresh(WS);
    // 1 setup-PR check + 1 run listing + 2 calls for the new run
    expect(logger.info).toHaveBeenCalledWith(
      'ci.refresh.complete',
      expect.objectContaining({ installations: 1, runs_seen: 1, accepted: 1, github_calls: 4 }),
    );
  });
});
