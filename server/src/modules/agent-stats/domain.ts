/**
 * Agent stats domain — pure calculations for accept rates, task sets, comparability.
 * No database access, no side effects.
 */

import type { StatPoint } from '@devdigest/shared';

/**
 * Calculate accept rate as accepted ÷ (accepted + dismissed).
 * Returns null when denominator is 0 (no triaged findings).
 */
export function acceptRate(accepted: number, dismissed: number): number | null {
  const triaged = accepted + dismissed;
  return triaged === 0 ? null : accepted / triaged;
}

/**
 * Calculate previous window accept rate from same parameters.
 */
export function previousAcceptRate(acceptedPrev: number, dismissedPrev: number): number | null {
  return acceptRate(acceptedPrev, dismissedPrev);
}

/**
 * Determine if agents are comparable based on their task sets.
 * Agents are NOT comparable if they reviewed different sets of (repo, pr) pairs.
 * Returns { comparable: bool, sharedCount: int, perAgentCounts: { agentId, count }[] }
 */
export function checkComparability(
  agentTaskSets: Array<{
    agentId: string;
    tasks: Set<string>; // "repo:pr" pairs
  }>,
): {
  comparable: boolean;
  sharedCount: number;
  perAgentCounts: Array<{ agentId: string; count: number }>;
} {
  const counts = agentTaskSets.map(({ agentId, tasks }) => ({
    agentId,
    count: tasks.size,
  }));

  // If only one or zero agents, they're trivially comparable
  if (agentTaskSets.length <= 1) {
    return {
      comparable: true,
      sharedCount: agentTaskSets[0]?.tasks.size ?? 0,
      perAgentCounts: counts,
    };
  }

  // Compute intersection of all task sets
  let shared = new Set(agentTaskSets[0]!.tasks);
  for (let i = 1; i < agentTaskSets.length; i++) {
    shared = new Set([...shared].filter((task) => agentTaskSets[i]!.tasks.has(task)));
  }

  // Not comparable if any agent has tasks the others don't
  const allTasksMatch = counts.every(({ count }) => count === shared.size);

  return {
    comparable: allTasksMatch,
    sharedCount: shared.size,
    perAgentCounts: counts,
  };
}

/**
 * Zero-fill a day series within a window (most recent 30, 60, or 90 days).
 * Returns array of { label (YYYY-MM-DD), value } from oldest to newest.
 */
export function daySeriesFilled(
  points: Array<{ label: string; value: number }>,
  windowDays: number,
): StatPoint[] {
  const now = new Date();
  const startDate = new Date(now);
  startDate.setUTCDate(startDate.getUTCDate() - windowDays + 1);

  const pointMap = new Map(points.map((p) => [p.label, p.value]));
  const result: StatPoint[] = [];

  for (let i = 0; i < windowDays; i++) {
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + i);
    const label = date.toISOString().substring(0, 10);
    result.push({
      label,
      value: pointMap.get(label) ?? 0,
    });
  }

  return result;
}

/**
 * Six UTC Monday-start weeks (w1 = oldest, w6 = current).
 * Returns [{ label: 'w1', CRITICAL: 0, WARNING: 0, SUGGESTION: 0 }, ...].
 */
export function weekSeriesFilled(
  byWeek: Array<{
    weekNumber: number; // 0=w1, 1=w2, ..., 5=w6
    CRITICAL: number;
    WARNING: number;
    SUGGESTION: number;
  }>,
): Array<{
  label: string;
  CRITICAL: number;
  WARNING: number;
  SUGGESTION: number;
}> {
  const weekMap = new Map(byWeek.map((w) => [w.weekNumber, w]));
  const result = [];

  for (let i = 0; i < 6; i++) {
    const week = weekMap.get(i) ?? {
      weekNumber: i,
      CRITICAL: 0,
      WARNING: 0,
      SUGGESTION: 0,
    };
    result.push({
      label: `w${i + 1}`,
      CRITICAL: week.CRITICAL,
      WARNING: week.WARNING,
      SUGGESTION: week.SUGGESTION,
    });
  }

  return result;
}

/**
 * Calculate previous-window cost delta.
 * Returns the change in absolute USD (positive = more expensive, negative = less expensive).
 * Returns null if either value is null.
 */
export function costDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) {
    return null;
  }
  return current - previous;
}

/**
 * Calculate average cost per run, excluding null values.
 * Returns null if no runs have known cost.
 */
export function averageCost(costValues: (number | null)[]): number | null {
  const known = costValues.filter((c) => c !== null) as number[];
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length;
}

/**
 * Calculate average latency per run, excluding null values.
 * Returns null if no runs have known latency.
 */
export function averageLatency(latencyValues: (number | null)[]): number | null {
  const known = latencyValues.filter((l) => l !== null) as number[];
  return known.length === 0 ? null : Math.round(known.reduce((a, b) => a + b, 0) / known.length);
}

/**
 * Top N items by share (count / total).
 * Returns items sorted by share descending, with share as a decimal (0..1).
 */
export function topByShare<T extends { count: number }>(
  items: T[],
  n: number,
): (T & { share: number })[] {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) return [];

  return items
    .map((item) => ({
      ...item,
      share: item.count / total,
    }))
    .sort((a, b) => b.share - a.share)
    .slice(0, n);
}

/**
 * Calculate UTC week number (0-5) for a date, where week 0 = oldest, week 5 = current.
 * Weeks are Monday-start.
 */
export function getWeekNumber(date: Date): number {
  const now = new Date();
  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  const diff = now.getTime() - date.getTime();
  const weekIndex = Math.floor(diff / msPerWeek);
  return Math.min(Math.max(5 - weekIndex, 0), 5); // Clamp to 0..5
}
