import type { CiInstallation, CiRefreshResult, RepoRef, WorkflowRunMeta } from '@devdigest/shared';
import { verifyArtifact } from '../domain/artifact-check.js';
import { buildIngestRecord } from '../domain/ingest-record.js';
import { statusFromSetupPr } from '../domain/installation.js';
import { extractArtifactFromZip } from '../domain/zip.js';
import { ARTIFACT_NAME, ARTIFACT_ZIP_MAX, WORKFLOW_FILE } from '../constants.js';
import type { CiGitHub, CiGitHubFactory, CiLogger, CiStore } from '../ports.js';

export interface CiRefreshServiceDeps {
  store: CiStore;
  github: CiGitHubFactory;
  logger: CiLogger;
}

type Skip = keyof CiRefreshResult['skipped'];

/** What happened to one new run: stored, skipped for a counted reason, or failed on our side. */
type RunOutcome =
  | { kind: 'accepted' }
  | { kind: 'duplicate' }
  | { kind: 'skipped'; reason: Skip; detail: string; message?: string };

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

function repoRef(fullName: string): RepoRef {
  const [owner = '', name = ''] = fullName.split('/');
  return { owner, name };
}

/**
 * Pull GitHub Actions results back into the studio (Flow B, CI-AC17–19). For every GitHub Actions
 * installation: update the setup-PR status while it is open, list the completed runs of its workflow
 * since it was installed, and ingest each new run whose artifact passes verification. Never throws for
 * GitHub trouble: the result is marked degraded and the stored rows stay.
 */
export class CiRefreshService {
  private readonly inFlight = new Map<string, Promise<CiRefreshResult>>();

  constructor(private readonly deps: CiRefreshServiceDeps) {}

  /** One refresh per workspace at a time: overlapping callers share the in-flight result. */
  async refresh(workspaceId: string): Promise<CiRefreshResult> {
    const running = this.inFlight.get(workspaceId);
    if (running) return running;

    const promise = this.doRefresh(workspaceId).finally(() => this.inFlight.delete(workspaceId));
    this.inFlight.set(workspaceId, promise);
    return promise;
  }

  private async doRefresh(workspaceId: string): Promise<CiRefreshResult> {
    const startedAt = Date.now();
    const result: CiRefreshResult = {
      accepted: 0,
      skipped: { rejected: 0, artifact_missing: 0, artifact_expired: 0, github_error: 0 },
      degraded: false,
      message: null,
    };
    const degrade = (message: string) => {
      result.degraded = true;
      result.message ??= message;
    };

    const targets = (await this.deps.store.listAllInstallations(workspaceId)).filter(
      (t) => t.installation.target_type === 'gha',
    );
    if (targets.length === 0) return result;

    let github: CiGitHub;
    try {
      github = await this.deps.github();
    } catch (err) {
      degrade(`GitHub is not reachable: ${errorMessage(err)}`);
      this.deps.logger.warn('ci.refresh.github_unavailable', { error: errorMessage(err) });
      return result;
    }

    const known = await this.deps.store.knownRunIds(workspaceId);
    let githubCalls = 0;
    let runsSeen = 0;

    for (const { installation, agentName } of targets) {
      const ref = repoRef(installation.repo);

      // the setup PR is checked only while it is open (merged → active, closed → pr_closed)
      if (installation.status === 'pr_open' && installation.setup_pr_number != null) {
        try {
          githubCalls += 1;
          const next = statusFromSetupPr(await github.getPullRequestState(ref, installation.setup_pr_number));
          if (next) await this.deps.store.updateInstallationStatus(workspaceId, installation.id, next);
        } catch (err) {
          degrade(`GitHub error reading the setup PR of ${installation.repo}: ${errorMessage(err)}`);
        }
      }

      let runs: WorkflowRunMeta[];
      try {
        githubCalls += 1;
        runs = await github.listWorkflowRuns(ref, WORKFLOW_FILE, { createdSince: installation.installed_at });
      } catch (err) {
        result.skipped.github_error += 1;
        degrade(`GitHub error listing runs of ${installation.repo}: ${errorMessage(err)}`);
        this.deps.logger.warn('ci.refresh.github_error', { repo: installation.repo, error: errorMessage(err) });
        continue;
      }

      for (const run of runs) {
        if (known.has(run.id)) continue;
        // only completed runs with a result are ingested; cancelled or skipped runs are not (Q12)
        if (run.conclusion !== 'success' && run.conclusion !== 'failure') continue;
        runsSeen += 1;

        const outcome = await this.ingestRun(workspaceId, github, installation, agentName, run, () => {
          githubCalls += 1;
        });
        if (outcome.kind === 'accepted') {
          result.accepted += 1;
          known.add(run.id);
        } else if (outcome.kind === 'duplicate') {
          known.add(run.id);
        } else {
          result.skipped[outcome.reason] += 1;
          if (outcome.message) degrade(outcome.message);
          this.deps.logger.info('ci.refresh.reject', { run_id: run.id, reason: outcome.detail });
        }
      }
    }

    this.deps.logger.info('ci.refresh.complete', {
      installations: targets.length,
      runs_seen: runsSeen,
      accepted: result.accepted,
      skipped_by_reason: result.skipped,
      github_calls: githubCalls,
      duration_ms: Date.now() - startedAt,
    });
    return result;
  }

  /** Two GitHub calls per new run: list its artifacts, download the result artifact. */
  private async ingestRun(
    workspaceId: string,
    github: CiGitHub,
    installation: CiInstallation,
    agentName: string,
    run: WorkflowRunMeta,
    countCall: () => void,
  ): Promise<RunOutcome> {
    const ref = repoRef(installation.repo);

    let artifacts;
    try {
      countCall();
      artifacts = await github.listRunArtifacts(ref, run.id);
    } catch (err) {
      return {
        kind: 'skipped',
        reason: 'github_error',
        detail: 'list_artifacts_failed',
        message: `GitHub error listing artifacts of run ${run.id}: ${errorMessage(err)}`,
      };
    }

    const artifact = artifacts.find((a) => a.name === ARTIFACT_NAME);
    if (!artifact) return { kind: 'skipped', reason: 'artifact_missing', detail: 'artifact_missing' };
    if (artifact.expired) return { kind: 'skipped', reason: 'artifact_expired', detail: 'artifact_expired' };
    if (artifact.size_in_bytes > ARTIFACT_ZIP_MAX) {
      return { kind: 'skipped', reason: 'rejected', detail: 'artifact_too_large' };
    }

    let zip: Buffer;
    try {
      countCall();
      zip = await github.downloadArtifact(ref, artifact.id, ARTIFACT_ZIP_MAX);
    } catch (err) {
      return {
        kind: 'skipped',
        reason: 'github_error',
        detail: 'download_failed',
        message: `GitHub error downloading the artifact of run ${run.id}: ${errorMessage(err)}`,
      };
    }

    let raw: string;
    try {
      raw = extractArtifactFromZip(zip).raw;
    } catch {
      return { kind: 'skipped', reason: 'rejected', detail: 'unreadable_artifact' };
    }

    const check = verifyArtifact(raw, run, installation.repo);
    if (!check.ok) return { kind: 'skipped', reason: 'rejected', detail: check.reason };

    try {
      const record = buildIngestRecord(check.artifact, run, { agentName, repo: installation.repo });
      const stored = await this.deps.store.ingestRun(workspaceId, {
        agentId: installation.agent_id,
        installationId: installation.id,
        record,
      });
      return { kind: stored === 'inserted' ? 'accepted' : 'duplicate' };
    } catch (err) {
      this.deps.logger.warn('ci.refresh.ingest_error', { run_id: run.id, error: errorMessage(err) });
      return {
        kind: 'skipped',
        reason: 'rejected',
        detail: 'store_failed',
        message: `Could not store run ${run.id}: ${errorMessage(err)}`,
      };
    }
  }
}
