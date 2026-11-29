import type { PrIntent, PrIntentState, UnifiedDiff } from '@devdigest/shared';

/**
 * Public surface of the intent module (R8). Other modules reach it only via
 * `container.intent` (typed here, built by `wiring.ts` in the composition root).
 */

/** Live run-log sink (the review RunLogger satisfies it structurally). */
export interface IntentRunLog {
  info(msg: string, data?: unknown): void;
  tool(msg: string, data?: unknown): void;
  result(msg: string, data?: unknown): void;
}

/** pino-like structured logger (e.g. `req.log`). */
export interface IntentLogSink {
  info(obj: unknown, msg?: string): void;
}

export interface IntentCallContext {
  /** Shared with the review call so both LLM calls correlate in the logs. */
  correlationId: string;
  logger?: IntentLogSink;
  log?: IntentRunLog;
}

export interface ReviewIntentResult {
  intent: PrIntent;
  /** true → stored intent matched the head SHA; no classifier call was made. */
  reused: boolean;
}

export interface IntentFacade {
  /** Stored intent + staleness; never calls the LLM. */
  get(workspaceId: string, prId: string): Promise<PrIntentState>;
  /** Always re-derives from a PR snapshot freshly synced from GitHub (when available). */
  derive(workspaceId: string, prId: string, ctx: IntentCallContext): Promise<PrIntentState>;
  /** Reuse the stored intent when its head SHA matches; otherwise derive and save. */
  resolveForReview(
    input: { workspaceId: string; prId: string; headSha: string; diff: UnifiedDiff },
    ctx: IntentCallContext,
  ): Promise<ReviewIntentResult>;
}
