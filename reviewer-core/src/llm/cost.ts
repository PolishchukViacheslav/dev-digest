/**
 * Cost attribution for model calls — pure, no I/O, no price table (the price book is injected).
 *
 * Source of a figure: `provider` = the provider reported the amount charged,
 * `estimate` = at least part of it came from a price book, null = unknown.
 */
export type CostSource = 'provider' | 'estimate';

/** One model request of a call (an initial attempt or a reprompt). */
export interface CostAttempt {
  /** Amount the provider reported for this attempt (OpenRouter `usage.cost`); null when absent. */
  reportedUsd: number | null;
  tokensIn: number;
  tokensOut: number;
}

export interface CostFigure {
  costUsd: number | null;
  costSource: CostSource | null;
}

const UNKNOWN: CostFigure = { costUsd: null, costSource: null };

/**
 * Cost of one call from its attempts. Per attempt: the reported amount, else the
 * price-book estimate for that attempt's tokens. All reported -> `provider`; any
 * price-book part -> `estimate`; an attempt with neither -> unknown (never a partial sum).
 */
export function callCost(
  attempts: CostAttempt[],
  model: string,
  estimateCost?: (model: string, tokensIn: number, tokensOut: number) => number | null,
): CostFigure {
  if (attempts.length === 0) return UNKNOWN;
  let total = 0;
  let allReported = true;
  for (const a of attempts) {
    if (typeof a.reportedUsd === 'number') {
      total += a.reportedUsd;
      continue;
    }
    const est = estimateCost?.(model, a.tokensIn, a.tokensOut) ?? null;
    if (est === null) return UNKNOWN;
    allReported = false;
    total += est;
  }
  return { costUsd: total, costSource: allReported ? 'provider' : 'estimate' };
}

/**
 * Cost of a whole run from its calls: the sum, unknown when any call is unknown.
 * `provider` only when every call is `provider`, otherwise `estimate`; null without calls.
 */
export function runCost(calls: CostFigure[]): CostFigure {
  if (calls.length === 0) return { costUsd: 0, costSource: null };
  let total = 0;
  let allProvider = true;
  for (const c of calls) {
    if (c.costUsd === null) return UNKNOWN;
    total += c.costUsd;
    if (c.costSource !== 'provider') allProvider = false;
  }
  return { costUsd: total, costSource: allProvider ? 'provider' : 'estimate' };
}
