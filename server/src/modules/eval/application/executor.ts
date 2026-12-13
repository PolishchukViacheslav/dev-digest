import { reviewPullRequest } from '@devdigest/reviewer-core';
import type { EvalCaseResult, LLMProvider, UnifiedDiff } from '@devdigest/shared';
import { ExternalServiceError } from '../../../platform/errors.js';
import { createPromptLogger } from '../../../platform/prompt-log.js';
import { CASE_TIMEOUT_MS, EVAL_TASK_LINE } from '../constants.js';
import { erroredCase, scoreCase } from '../domain/matching.js';
import type { CaseCounts, ErrorReason } from '../domain/types.js';
import type { EvalAgentConfig, EvalCallContext, SnapshotCase } from '../ports.js';

export interface RunCaseDeps {
  parseDiff: (raw: string) => UnifiedDiff;
  verbose: boolean;
  /** Test seam; defaults to CASE_TIMEOUT_MS. */
  timeoutMs?: number;
}

export interface RunCaseContext {
  runId: string;
  correlationId: string;
  logger?: EvalCallContext['logger'];
}

/** One case outcome: the storable result (capped) and the uncapped counts for metrics. */
export interface RunCaseOutcome {
  result: EvalCaseResult;
  counts: CaseCounts;
}

class CaseTimeoutError extends Error {
  constructor() {
    super('eval case timed out');
    this.name = 'CaseTimeoutError';
  }
}

/** Resolves when `p` settles (either way) or after `graceMs`, whichever comes first. */
async function settledOrGrace(p: Promise<unknown>, graceMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([p.then(() => undefined, () => undefined), new Promise<void>((r) => (timer = setTimeout(r, graceMs)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** ZodError of either zod instance (server vs reviewer-core): match by shape, not instanceof. */
function isZodLike(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { name?: unknown }).name === 'ZodError' &&
    Array.isArray((err as { issues?: unknown }).issues)
  );
}

/**
 * Copy of the classification in onboarding/service.ts (R8: no cross-module import). By type first
 * (ZodError, ExternalServiceError carrying the raw answer), then by message as a last resort.
 */
export function classifyCaseError(err: unknown): Extract<ErrorReason, 'timeout' | 'invalid_output' | 'provider_error'> {
  if (err instanceof CaseTimeoutError) return 'timeout';
  if (isZodLike(err)) return 'invalid_output';
  if (err instanceof ExternalServiceError) {
    const d = err.details;
    if (typeof d === 'object' && d !== null && 'raw' in d) return 'invalid_output';
  }
  if (err instanceof Error && /schema validation/i.test(err.message)) return 'invalid_output';
  return 'provider_error';
}

/**
 * Runs one frozen case through the review engine. The model input is only: the snapshotted prompt, the
 * enabled skill blocks, the frozen diff and the frozen PR title/description (untrusted block). No repo map,
 * callers, specs, memory, intent or session (EP-AC10). Never throws: failures become an errored case.
 */
export async function runCase(
  snapshotCase: SnapshotCase,
  config: EvalAgentConfig,
  llm: LLMProvider,
  deps: RunCaseDeps,
  ctx: RunCaseContext,
): Promise<RunCaseOutcome> {
  const started = Date.now();
  const { input } = snapshotCase;
  const timeoutMs = deps.timeoutMs ?? CASE_TIMEOUT_MS;
  let timedOut = false;
  let review: Promise<unknown> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const base = ctx.logger
      ? { info: (o: unknown, m?: string) => ctx.logger?.info(o as Record<string, unknown>, m ?? '') }
      : undefined;
    const logger = createPromptLogger(
      base,
      { correlationId: ctx.correlationId, runId: ctx.runId, caseId: snapshotCase.id },
      deps.verbose,
    );
    const skills = config.skills.map((s) => `### Skill: ${s.name} (${s.type})\n${s.body.trim()}`);
    const hasPr = input.pr.title.trim() !== '' || input.pr.description.trim() !== '';
    const engine = reviewPullRequest({
      systemPrompt: config.systemPrompt,
      model: config.model,
      diff: deps.parseDiff(input.diff),
      llm,
      strategy: config.strategy,
      ...(skills.length > 0 ? { skills } : {}),
      ...(hasPr ? { prDescription: `Title: ${input.pr.title}\n\n${input.pr.description}` } : {}),
      task: EVAL_TASK_LINE,
      correlationId: ctx.correlationId,
      logger,
      checkCancelled: () => {
        if (timedOut) throw new CaseTimeoutError();
      },
    });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new CaseTimeoutError());
      }, timeoutMs);
    });
    // A late rejection of the abandoned engine call must not become an unhandled rejection.
    engine.catch(() => undefined);
    review = engine;
    const outcome = await Promise.race([engine, timeout]);
    const { result, counts } = scoreCase({
      caseId: snapshotCase.id,
      caseName: snapshotCase.name,
      expectation: snapshotCase.expectation,
      kept: outcome.review.findings,
      dropped: outcome.dropped,
      tokensIn: outcome.tokensIn,
      tokensOut: outcome.tokensOut,
      costUsd: outcome.costUsd,
      durationMs: Date.now() - started,
    });
    return { result, counts };
  } catch (err) {
    const reason = classifyCaseError(err);
    const errored = { ...erroredCase(snapshotCase, reason, Date.now() - started), findings: [] };
    // The model call cannot be cancelled: keep this worker slot occupied until it settles, so no more than
    // RUN_CONCURRENCY calls are in flight. Bounded by one more case timeout, so a call that never settles cannot
    // leak the slot forever. The result stays `timeout`.
    if (timedOut && review) await settledOrGrace(review, timeoutMs);
    return {
      result: errored,
      counts: { type: snapshotCase.expectation.type, status: 'errored', matched: 0, kept: 0, dropped: 0 },
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
