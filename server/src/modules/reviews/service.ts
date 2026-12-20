import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import type {
  AgentEstimate,
  FindingActionKind,
  LearnRequest,
  LearnResponse,
  MemorySource,
  MultiAgentRun,
  MultiAgentRunSummary,
  RunEventKind,
  RunTrace,
} from '@devdigest/shared';
import { Severity } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import { ReviewRepository } from './repository.js';
import { type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { reviewToDto } from './helpers.js';
import { redactSecrets } from '../../platform/redact.js';
import { composeMultiRun, summarizeMultiRun } from './domain/multi-run.js';
import { ESTIMATE_SAMPLE_RUNS, estimateForAgent } from './domain/estimates.js';
import { RECENT_MULTI_RUNS_LIMIT } from './constants.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over container.runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
export class ReviewService {
  private repo: ReviewRepository;
  private agents: Container['agentsRepo'];
  private executor: ReviewRunExecutor;

  constructor(private container: Container) {
    this.repo = new ReviewRepository(container.db);
    this.agents = container.agentsRepo;
    this.executor = new ReviewRunExecutor(container, this.repo, this.agents);
  }

  // ===========================================================================
  // Run a review for one or all enabled agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents to run. `agentIds` → exactly those agents (each must belong to the
   * workspace, request order kept); `all` → all enabled agents; else a single agent.
   */
  async resolveTargets(
    workspaceId: string,
    opts: { agentId?: string; all?: boolean; agentIds?: string[] },
  ): Promise<AgentRow[]> {
    if (opts.agentIds) {
      const byId = new Map((await this.agents.list(workspaceId)).map((a) => [a.id, a] as const));
      const targets: AgentRow[] = [];
      for (const id of opts.agentIds) {
        const agent = byId.get(id);
        if (!agent) {
          throw new AppError('invalid_run_request', `Unknown agent in agentIds: ${id}`, 400);
        }
        targets.push(agent);
      }
      return targets;
    }
    if (opts.all) return this.agents.listEnabled(workspaceId);
    if (opts.agentId) {
      const agent = await this.agents.getById(workspaceId, opts.agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      return [agent];
    }
    throw new AppError('invalid_run_request', 'Provide agentId or all:true', 400);
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    return this.repo.deleteAgentRun(workspaceId, runId);
  }

  /**
   * Cancel an in-flight run. Signals a live runner to stop at its next
   * checkpoint AND marks the DB row cancelled + completes the bus immediately —
   * so cancel also works for ORPHANED runs (whose background process died on a
   * server restart) where signalling alone would do nothing.
   */
  async cancelRun(runId: string): Promise<void> {
    this.publish(runId, 'info', 'Cancellation requested — stopping…');
    this.container.runBus.cancel(runId);
    await this.repo.cancelRunIfRunning(runId);
    this.container.runBus.complete(runId);
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Run a review for each target agent. Each agent gets its own runId
   * (= agent_runs.id) created up-front so the SSE route can be subscribed
   * before/while the run progresses. A partial failure in one agent does not
   * abort the others.
   */
  async runReview(
    workspaceId: string,
    prId: string,
    targets: AgentRow[],
    logger?: Logger,
    correlationId?: string,
    opts: { multi?: boolean } = {},
  ): Promise<{
    runs: { run_id: string; agent_id: string; agent_name: string }[];
    reviews: ReviewDto[];
    multi_run_id: string | null;
  }> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    // Create the agent_run rows up front so a runId is available IMMEDIATELY —
    // the client persists these in global state and subscribes to the SSE
    // stream. The actual (slow) review runs in the background below.
    const runs: { run_id: string; agent_id: string; agent_name: string }[] = [];
    const jobs: { agent: AgentRow; runId: string }[] = [];
    let multiRunId: string | null = null;
    if (opts.multi) {
      // A multi-agent run: the parent row and every agent run in one transaction.
      const created = await this.repo.createMultiRunWithRuns({
        workspaceId,
        prId,
        agents: targets.map((a) => ({ agentId: a.id, provider: a.provider, model: a.model })),
      });
      multiRunId = created.multiRunId;
      targets.forEach((agent, i) => {
        const runId = created.runIds[i]!;
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      });
    } else {
      for (const agent of targets) {
        const runId = await this.repo.createAgentRun({
          workspaceId,
          agentId: agent.id,
          prId,
          provider: agent.provider,
          model: agent.model,
        });
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      }
    }

    // Fire-and-forget: the HTTP response returns now with the runIds; reviews
    // are persisted as each agent finishes and the client refetches on SSE done.
    void this.executor
      .executeRuns(workspaceId, pull, repo, jobs, logger, correlationId ?? randomUUID(), multiRunId)
      .catch((err) => {
        logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
      });

    return { runs, reviews: [], multi_run_id: multiRunId };
  }

  private publish(runId: string, kind: RunEventKind, msg: string, data?: unknown) {
    return this.container.runBus.publish(runId, kind, msg, data);
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  /**
   * Learn from a triaged finding: save one memory entry (through the memory facade) with the
   * provenance of the finding. Only an accepted or dismissed finding can be learned from.
   */
  async learnFinding(
    ctx: { workspaceId: string; userId: string },
    findingId: string,
    request: LearnRequest,
  ): Promise<LearnResponse> {
    const found = await this.repo.findingContext(findingId);
    if (!found || found.pull.workspaceId !== ctx.workspaceId) throw new NotFoundError('Finding not found');
    const { finding, review, pull } = found;

    const decision = finding.acceptedAt ? 'accepted' : finding.dismissedAt ? 'dismissed' : null;
    if (!decision) {
      throw new AppError('finding_not_triaged', 'Accept or dismiss the finding before learning from it', 422);
    }

    const [agent, repo, multiRunId] = await Promise.all([
      review.agentId ? this.agents.getById(ctx.workspaceId, review.agentId) : undefined,
      this.repo.getRepo(pull.repoId),
      review.runId ? this.repo.multiRunIdOfRun(review.runId) : null,
    ]);
    const repoName = repo?.fullName ?? pull.repoId;
    const source: MemorySource = {
      repo_id: pull.repoId,
      finding_id: finding.id,
      run_id: review.runId,
      multi_run_id: multiRunId,
      agent_id: review.agentId,
      agent_name: agent?.name ?? null,
      decision,
      file: finding.file,
      start_line: finding.startLine,
      end_line: finding.endLine,
      title: redactSecrets(finding.title),
      category: finding.category,
      // A learned dismissal never suppresses a finding more severe than this one (MAR-AC29).
      severity: Severity.safeParse(finding.severity).data ?? null,
      pr: pull.number,
      context: redactSecrets(`${decision} finding "${finding.title}" on ${repoName}#${pull.number}`),
    };
    return this.container.memory.learn({
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      repoId: pull.repoId,
      findingId: finding.id,
      request,
      source,
    });
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  /** Mean duration and cost of the last completed runs of every agent of the workspace. */
  async agentEstimates(workspaceId: string): Promise<AgentEstimate[]> {
    const agents = await this.agents.list(workspaceId);
    return Promise.all(
      agents.map(async (a) =>
        estimateForAgent(a.id, await this.repo.recentDoneRuns(workspaceId, a.id, ESTIMATE_SAMPLE_RUNS)),
      ),
    );
  }

  /** The newest multi-agent runs of the workspace (≤ 10). */
  async listMultiRuns(workspaceId: string): Promise<MultiAgentRunSummary[]> {
    const rows = await this.repo.listRecentMultiRuns(workspaceId, RECENT_MULTI_RUNS_LIMIT);
    return rows.map(summarizeMultiRun);
  }

  /** One multi-agent run with columns, totals and finding groups; 404 for another workspace. */
  async getMultiRun(workspaceId: string, multiRunId: string): Promise<MultiAgentRun> {
    const aggregate = await this.repo.getMultiRunAggregate(workspaceId, multiRunId);
    if (!aggregate) throw new NotFoundError('Multi-agent run not found');
    return composeMultiRun(aggregate, new Date());
  }

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    return rows.map(({ review, findings }) =>
      reviewToDto(review, findings, review.agentId ? names.get(review.agentId) : null),
    );
  }

  async getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return this.repo.getRunTrace(runId);
  }
}
