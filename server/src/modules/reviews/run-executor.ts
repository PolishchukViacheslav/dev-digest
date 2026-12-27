import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import type { MemoryPulled, Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import {
  reviewPullRequest,
  countBlockers,
  gateTriggered,
  renderIntentSection,
  estimateTokens,
  scoreFromFindings,
  type PromptIntent,
} from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import { redactSecrets } from '../../platform/redact.js';
import { createPromptLogger } from '../../platform/prompt-log.js';
import * as schema from '../../db/schema.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow } from './repository.js';
import { EMPTY_DIFF_ERROR, REVIEW_STRATEGY } from './constants.js';
import { suppress, type DismissalAnchor } from './domain/suppression.js';
import {
  memoryLine,
  promptTokens,
  redactAssembly,
  traceCalls,
  traceGroundingDropped,
} from './domain/trace-extras.js';
import { taskLine } from './helpers.js';
import { loadDiff } from './diff-loader.js';

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/** What every agent of one execution shares: correlation id, the memory pulled once, the dismissal anchors, the intent. */
type AgentRunContext = {
  correlationId: string;
  memory: MemoryPulled[];
  anchors: DismissalAnchor[];
  promptIntent?: PromptIntent;
  logger?: Logger;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService; behaviour unchanged). Loads the diff + intent once, then
 * map-reduces each agent, streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces each agent, streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: { agent: AgentRow; runId: string }[],
    logger?: Logger,
    correlationId: string = randomUUID(),
    multiRunId: string | null = null,
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id, correlationId },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (rawMsg: string) => {
      const msg = redactSecrets(rawMsg);
      for (const { runId, agent } of jobs) {
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
        kind: 'tool',
      });
    } catch (err) {
      runLog.error(`Failed to load PR diff: ${(err as Error).message}`);
      await failAll(`Failed to load PR diff: ${(err as Error).message}`);
      return;
    }
    // The diff is loaded once for the whole execution, however many agents run on it.
    logger?.info({ prId: pull.id, multiRunId, files: diff.files.length, agents: jobs.length }, 'review: diff loaded');
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // A multi-run on a PR with no changed files fails every agent run instead of reporting approve
    // (the PR's files are synced by the pulls routes, which the client calls first).
    if (multiRunId && diff.files.length === 0) {
      runLog.error(EMPTY_DIFF_ERROR);
      await failAll(EMPTY_DIFF_ERROR);
      return;
    }

    // PR intent — derived ONCE per execution (shared pre-work, fanned out to
    // every run's Live Log), reused from the store while the head SHA is
    // unchanged. Best-effort: a failure never fails the review, it only runs
    // without the intent section / scope gate.
    let promptIntent: PromptIntent | undefined;
    try {
      const { intent } = await this.container.intent.resolveForReview(
        { workspaceId, prId: pull.id, headSha: pull.headSha, diff },
        { correlationId, log: runLog, ...(logger ? { logger } : {}) },
      );
      promptIntent = {
        summary: intent.intent,
        inScope: intent.in_scope,
        outOfScope: intent.out_of_scope,
        confidence: intent.confidence,
        missingContext: intent.missing_context,
      };
      const section = renderIntentSection(promptIntent);
      runLog.info(
        `Intent injected into review prompt (## PR intent & scope, ${section.length} chars ≈ ${estimateTokens(section)} tokens) + scope policy`,
      );
    } catch (err) {
      runLog.info(`Intent unavailable — reviewing without intent scope (${(err as Error).message})`);
    }

    // Memory — selected ONCE per execution; every agent gets the same entries (and the same
    // dismissal anchors). Best-effort: a failure reviews without memory and never fails the run.
    let memory: MemoryPulled[] = [];
    let anchors: DismissalAnchor[] = [];
    try {
      const picked = await this.container.memory.selectForRun({ workspaceId, repoId: pull.repoId, diff });
      const dismissals = await this.container.memory.learnedDismissals({ workspaceId, repoId: pull.repoId });
      memory = picked;
      anchors = dismissals;
      if (memory.length > 0 || anchors.length > 0) {
        runLog.info(`Memory: ${memory.length} entr${memory.length === 1 ? 'y' : 'ies'} pulled, ${anchors.length} learned dismissal(s)`);
      }
    } catch {
      memory = [];
      anchors = [];
      runLog.info('memory unavailable — reviewing without memory');
    }

    // Fan-out: every agent runs concurrently, each isolated (a failure never aborts the others).
    const ctx = {
      correlationId,
      memory,
      anchors,
      ...(promptIntent ? { promptIntent } : {}),
      ...(logger ? { logger } : {}),
    };
    await Promise.allSettled(
      jobs.map((job) => this.runJob(workspaceId, pull, repo, diff, job, runLog, ctx)),
    );
  }

  /** One agent of the fan-out: run it and log the outcome. Never rejects for an agent failure. */
  private async runJob(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    { agent, runId }: { agent: AgentRow; runId: string },
    runLog: RunLogger,
    ctx: AgentRunContext,
  ): Promise<void> {
    const logger = ctx.logger;
    const agentStart = Date.now();
    logger?.info(
      { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
      `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
    );
    try {
      const outcome = await this.runOneAgent(workspaceId, pull, repo, diff, agent, runId, runLog, ctx);
      logger?.info(
        {
          runId,
          agent: agent.name,
          findings: outcome.findings.length,
          grounding: outcome.grounding,
          durationMs: Date.now() - agentStart,
        },
        `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
      );
    } catch (err) {
      // runOneAgent already persisted the failure/cancel (status + error +
      // trace) and completed the bus; here we only log at the run level.
      const cancelled = err instanceof RunCancelledError;
      logger?.[cancelled ? 'info' : 'error'](
        { runId, agent: agent.name, err: (err as Error).message, durationMs: Date.now() - agentStart },
        `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
      );
    }
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    ctx: AgentRunContext,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // Skills linked to this agent, in the agent's order; globally disabled ones
      // are skipped. Each body gets a heading so the model (and the trace's
      // "Skills" block) can tell them apart; assemblePrompt joins them under
      // "## Skills / rules".
      const linkedSkills = await this.container.agentsRepo.linkedSkills(agent.id);
      const skillBlocks = linkedSkills
        .filter((l) => l.skill.enabled)
        .map((l) => `### Skill: ${l.skill.name} (${l.skill.type})\n${l.skill.body.trim()}`);
      if (skillBlocks.length) runLog.info(`skills: ${skillBlocks.length} enabled skill(s) attached`);

      // Project documents attached to the agent (directly or through enabled
      // skills): read off the clone, cut to the token budget. Never fails the run.
      const projectCtx = await this.container.projectContext.resolveForRun({
        workspaceId,
        agentId: agent.id,
        clonePath: repo.clonePath,
      });
      if (projectCtx.logLine) runLog.info(projectCtx.logLine);
      if (projectCtx.capLogLine) runLog.info(projectCtx.capLogLine);

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        task,
        ...(skillBlocks.length ? { skills: skillBlocks } : {}),
        // Memory pulled for this run (selected once for the whole execution). reviewer-core wraps
        // the block as untrusted data.
        ...(ctx.memory.length ? { memory: ctx.memory.map(memoryLine) } : {}),
        ...(projectCtx.docs.length > 0 ? { specs: projectCtx.docs } : {}),
        // PR intent (derived once in executeRuns) → "## PR intent & scope" +
        // scope policy + scope gate. Omitted → prompt identical to no-intent.
        ...(ctx.promptIntent ? { intent: ctx.promptIntent } : {}),
        correlationId: ctx.correlationId,
        logger: createPromptLogger(
          ctx.logger,
          { correlationId: ctx.correlationId, prId: pull.id, runId, agent: agent.name },
          this.container.config.promptLogVerbose,
        ),
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      // The model call cannot be aborted: if the run was stopped (or already completed by a stop)
      // while it was in flight, its result is discarded instead of being stored over `cancelled`.
      if (this.container.runBus.isCancelled(runId) || this.container.runBus.isComplete(runId)) {
        throw new RunCancelledError();
      }
      const { tokensIn, tokensOut, grounding, costUsd, costSource } = outcome;

      // Learned dismissals are suppressed AFTER the grounding gate; the score and the blockers
      // are then computed from what is stored.
      const { kept: keptFindings, suppressed } = suppress(outcome.review.findings, ctx.anchors);
      if (suppressed.length > 0) {
        runLog.info(`Suppressed ${suppressed.length} finding(s) matching a learned dismissal`);
      }
      const score = scoreFromFindings(keptFindings);
      // The model's verdict was given for the findings before suppression; when some were dropped it is
      // recomputed from what is stored, by the same rule as the review event (none → approve, gate → request_changes).
      const verdict: Review['verdict'] =
        suppressed.length === 0
          ? outcome.review.verdict
          : keptFindings.length === 0
            ? 'approve'
            : gateTriggered(keptFindings, agent.ciFailOn)
              ? 'request_changes'
              : 'comment';

      // ---- Persist review + findings ----------------------------------------
      const review = await this.repo.insertReview({
        workspaceId,
        prId: pull.id,
        agentId: agent.id,
        runId,
        kind: 'review',
        verdict,
        summary: outcome.review.summary,
        score,
        model: agent.model,
      });
      const findingRows = await this.repo.insertFindings(review.id, keptFindings);
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart.
      await this.repo.markReviewed(pull.id, pull.headSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        costUsd,
        costSource,
        findingsCount: findingRows.length,
        grounding,
        score,
        blockers,
        error: null,
      });

      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          findings: findingRows.length,
          grounding,
          cost_usd: costUsd,
        },
        prompt_assembly: redactAssembly(outcome.assembly),
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: redactSecrets(outcome.raw),
        memory_pulled: ctx.memory,
        specs_read: projectCtx.specsRead,
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId).map((l) => ({ ...l, msg: redactSecrets(l.msg) })),
        prompt_tokens: promptTokens(outcome.sections),
        calls: traceCalls(outcome.calls),
        grounding_dropped: traceGroundingDropped(outcome.dropped),
        suppressed,
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: { ...outcome.review, findings: keptFindings, score } };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : redactSecrets((err as Error).message);
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      await this.repo
        .saveRunTrace(
          runId,
          this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start, ctx.memory),
        )
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
    memoryPulled: MemoryPulled[] = [],
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, findings: 0, grounding, cost_usd: null },
      prompt_assembly: { system: redactSecrets(agent.systemPrompt), skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: memoryPulled,
      specs_read: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: redactSecrets(e.msg) })),
    };
  }
}
