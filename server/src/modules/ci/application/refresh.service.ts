import { CiRefreshResult, WorkflowRunMeta } from '@devdigest/shared';
import { verifyArtifact } from '../domain/artifact-check.js';
import { buildIngestRecord } from '../domain/ingest-record.js';
import { extractArtifactFromZip } from '../domain/zip.js';
import { WORKFLOW_FILE, RUNS_LIST_MAX } from '../constants.js';
import type { CiStore, CiLogger } from '../ports.js';

export interface CiRefreshServiceDeps {
  store: CiStore;
  github: () => any; // GitHubClient
  logger: CiLogger;
}

export class CiRefreshService {
  private inFlightPromises = new Map<string, Promise<CiRefreshResult>>();

  constructor(private deps: CiRefreshServiceDeps) {}

  /**
   * Refresh CI runs for all installations in a workspace.
   * This is an idempotent, coalesced operation (one in-flight promise per workspace).
   * Returns the refresh result with counts of accepted, skipped runs by reason, and degradation status.
   */
  async refresh(workspaceId: string): Promise<CiRefreshResult> {
    // Coalesce: if a refresh is already in flight, return that promise
    if (this.inFlightPromises.has(workspaceId)) {
      return this.inFlightPromises.get(workspaceId)!;
    }

    const promise = this.doRefresh(workspaceId);
    this.inFlightPromises.set(workspaceId, promise);

    try {
      return await promise;
    } finally {
      this.inFlightPromises.delete(workspaceId);
    }
  }

  private async doRefresh(workspaceId: string): Promise<CiRefreshResult> {
    const result: CiRefreshResult = {
      accepted: 0,
      skipped: {
        rejected: 0,
        artifact_missing: 0,
        artifact_expired: 0,
        github_error: 0,
      },
      degraded: false,
      message: null,
    };

    const github = this.deps.github();
    const knownIds = await this.deps.store.knownRunIds(workspaceId);

    // Get all installations
    const installations = await this.deps.store.listInstallations(workspaceId, ''); // All agents
    if (installations.length === 0) {
      return result;
    }

    let totalGithubCalls = 0;
    const skippedByReason: Record<string, number> = {};

    for (const inst of installations) {
      // Skip non-gha targets (they don't auto-ingest)
      if (inst.target_type !== 'gha') continue;

      // Update PR status (pr_open → active/pr_closed)
      try {
        const prState = await github.getPullRequestState(
          { owner: inst.repo.split('/')[0], name: inst.repo.split('/')[1] },
          inst.setup_pr_number!,
        );
        if (prState === 'merged' || prState === 'closed') {
          await this.deps.store.updateInstallationStatus(workspaceId, inst.id, 'active');
        }
      } catch {
        // Ignore PR state errors (PR may not exist yet)
      }

      // List workflow runs
      let runMetas: WorkflowRunMeta[] = [];
      try {
        const repoRef = { owner: inst.repo.split('/')[0], name: inst.repo.split('/')[1] };
        runMetas = await github.listWorkflowRuns(repoRef, WORKFLOW_FILE, {
          createdSince: inst.installed_at,
        });
        totalGithubCalls += 1;
      } catch (err) {
        result.degraded = true;
        result.message = `GitHub error listing runs: ${err instanceof Error ? err.message : String(err)}`;
        this.deps.logger.warn('ci.refresh.github_error', { error: result.message });
        result.skipped.github_error += 1;
        continue;
      }

      // Process runs (max 20 new per installation, newest first)
      let processedCount = 0;
      for (const run of runMetas) {
        if (processedCount >= RUNS_LIST_MAX) break;
        if (knownIds.has(run.id)) continue; // Skip already ingested

        processedCount += 1;

        // Check conclusion (success/failure only)
        if (run.conclusion !== 'success' && run.conclusion !== 'failure') {
          skippedByReason.invalid_conclusion = (skippedByReason.invalid_conclusion || 0) + 1;
          continue;
        }

        // List artifacts
        let artifacts: any[] = [];
        try {
          const repoRef = { owner: inst.repo.split('/')[0], name: inst.repo.split('/')[1] };
          artifacts = await github.listRunArtifacts(repoRef, run.id);
          totalGithubCalls += 1;
        } catch (err) {
          result.degraded = true;
          skippedByReason.github_error = (skippedByReason.github_error || 0) + 1;
          continue;
        }

        // Find devdigest-result artifact
        const resultArtifact = artifacts.find((a) => a.name === 'devdigest-result');
        if (!resultArtifact) {
          skippedByReason.artifact_missing = (skippedByReason.artifact_missing || 0) + 1;
          this.deps.logger.info('ci.refresh.no_artifact', { run_id: run.id });
          continue;
        }

        if (resultArtifact.expired) {
          skippedByReason.artifact_expired = (skippedByReason.artifact_expired || 0) + 1;
          continue;
        }

        // Download artifact
        let artifactBuffer: Buffer;
        try {
          const repoRef = { owner: inst.repo.split('/')[0], name: inst.repo.split('/')[1] };
          artifactBuffer = await github.downloadArtifact(repoRef, resultArtifact.id, 1024 * 1024);
          totalGithubCalls += 1;
        } catch (err) {
          skippedByReason.rejected = (skippedByReason.rejected || 0) + 1;
          this.deps.logger.info('ci.refresh.reject', {
            run_id: run.id,
            reason: 'download_failed',
            error: err instanceof Error ? err.message : String(err),
          });
          continue;
        }

        // Extract and verify artifact
        let raw: string;
        try {
          const extracted = extractArtifactFromZip(artifactBuffer);
          raw = extracted.raw;
        } catch (err) {
          skippedByReason.rejected = (skippedByReason.rejected || 0) + 1;
          this.deps.logger.info('ci.refresh.reject', {
            run_id: run.id,
            reason: 'unzip_failed',
            error: err instanceof Error ? err.message : String(err),
          });
          continue;
        }

        const checkResult = verifyArtifact(raw, run, inst.repo);
        if (!checkResult.ok) {
          skippedByReason.rejected = (skippedByReason.rejected || 0) + 1;
          this.deps.logger.info('ci.refresh.reject', {
            run_id: run.id,
            reason: checkResult.reason,
          });
          continue;
        }

        // Ingest the run
        try {
          const ingestRecord = buildIngestRecord(checkResult.artifact, run, inst.agent_id);

          // Find the agent name (from artifact if available)
          const agentName = checkResult.artifact.provenance.agent || 'unknown';

          const result_insert = await this.deps.store.ingestRun(workspaceId, inst.agent_id, {
            agentRunInsert: ingestRecord.agentRunInsert,
            runTrace: ingestRecord.runTrace,
            ciRunInsert: ingestRecord.ciRunInsert,
            githubRunId: run.id,
            // GitHub numbers attempts from 1; the field is absent on some payloads.
            runAttempt: run.run_attempt ?? 1,
            repo: inst.repo,
            headSha: run.head_sha,
          });

          if (result_insert === 'inserted') {
            result.accepted += 1;
            knownIds.add(run.id);
          }
        } catch (err) {
          this.deps.logger.warn('ci.refresh.ingest_error', {
            run_id: run.id,
            error: err instanceof Error ? err.message : String(err),
          });
          skippedByReason.rejected = (skippedByReason.rejected || 0) + 1;
        }
      }
    }

    // Update result
    if (skippedByReason.rejected) result.skipped.rejected = skippedByReason.rejected;
    if (skippedByReason.artifact_missing) result.skipped.artifact_missing = skippedByReason.artifact_missing;
    if (skippedByReason.artifact_expired) result.skipped.artifact_expired = skippedByReason.artifact_expired;

    // Log
    this.deps.logger.info('ci.refresh.complete', {
      installations: installations.length,
      accepted: result.accepted,
      skipped: result.skipped,
      github_calls: totalGithubCalls,
    });

    return result;
  }

  /**
   * This would normally be called by a background job or SSE, but for now it's just the refresh method.
   */
  async listInstallations(workspaceId: string, agentId: string) {
    return this.deps.store.listInstallations(workspaceId, agentId);
  }
}
