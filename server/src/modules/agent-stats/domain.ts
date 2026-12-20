/**
 * Agent stats domain — pure calculations for windows, accept rates, task sets,
 * comparability, series and breakdowns. No database access, no side effects.
 *
 * Definitions (specs/export-to-ci.md, Contracts → Definitions):
 * - a run is any agent run in the window that is not running, local or CI;
 * - averages use runs with a known value; a null cost is unknown, never 0;
 * - the accept rate counts only findings triaged in the studio (decision Q5):
 *   CI findings add to the finding totals but are never triaged;
 * - weeks and days are UTC buckets; a task is a (repository, PR number) pair (Q22).
 */

import type { StatPoint } from '@devdigest/shared';
import { DAY_MS, TOP_MEMORY_TEXT_MAX, WEEK_MS, WEEKLY_BARS } from './constants.js';

// ---------------------------------------------------------------------------
// Domain records (the stats store returns these; see ports.ts)
// ---------------------------------------------------------------------------

export type RunSource = 'local' | 'ci';

/** One completed agent run (local review or ingested CI run). */
export interface StatsRun {
  runId: string;
  /** null when the agent was deleted (agent_runs.agent_id is set null). */
  agentId: string | null;
  source: RunSource;
  status: string;
  /** "owner/name" of the reviewed repository, when known. */
  repo: string | null;
  prNumber: number | null;
  model: string | null;
  costUsd: number | null;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  findingsCount: number | null;
  ranAt: Date;
}

/** One finding attributed to an agent: a studio finding (triageable) or a CI finding (never triaged). */
export interface StatsFinding {
  agentId: string | null;
  source: 'studio' | 'ci';
  severity: string;
  category: string;
  /** When the finding was produced (review created / CI run ran). */
  at: Date;
  acceptedAt: Date | null;
  dismissedAt: Date | null;
}

export interface StatsAgent {
  id: string;
  name: string;
  enabled: boolean;
}

/** How many runs in the window used one skill / pulled one memory entry. */
export interface UsageCount {
  label: string;
  runs: number;
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

export interface StatsWindow {
  /** UTC midnight of the first day of the period (the period is `days` whole UTC days ending today). */
  start: Date;
  /** Start of the previous period of the same length (for deltas). */
  prevStart: Date;
  /** UTC Monday 00:00 of the oldest of the six weekly bars. */
  weeksStart: Date;
  /** Earliest instant any figure needs: min(prevStart, weeksStart). */
  since: Date;
}

export function utcDayStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** UTC Monday 00:00 of the week containing `d`. */
export function utcWeekStart(d: Date): Date {
  const day = utcDayStart(d);
  const sinceMonday = (day.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  return new Date(day.getTime() - sinceMonday * DAY_MS);
}

export function statsWindow(now: Date, days: number): StatsWindow {
  const start = new Date(utcDayStart(now).getTime() - (days - 1) * DAY_MS);
  const prevStart = new Date(start.getTime() - days * DAY_MS);
  const weeksStart = new Date(utcWeekStart(now).getTime() - (WEEKLY_BARS - 1) * WEEK_MS);
  const since = prevStart < weeksStart ? prevStart : weeksStart;
  return { start, prevStart, weeksStart, since };
}

/** Items at or after `from` (and before `to`, when given). */
export function within<T>(items: T[], at: (item: T) => Date, from: Date, to?: Date): T[] {
  return items.filter((i) => {
    const t = at(i).getTime();
    return t >= from.getTime() && (to === undefined || t < to.getTime());
  });
}

// ---------------------------------------------------------------------------
// Accept rate (CI-AC26, Q5)
// ---------------------------------------------------------------------------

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

export interface TriageCounts {
  accepted: number;
  dismissed: number;
  /** Untriaged findings: studio findings nobody acted on, plus every CI finding. */
  untriaged: number;
}

/**
 * Triage counts over findings. Only studio findings can be accepted or
 * dismissed (Q5); a finding both accepted and dismissed counts once, as accepted.
 */
export function triageCounts(findings: Pick<StatsFinding, 'source' | 'acceptedAt' | 'dismissedAt'>[]): TriageCounts {
  let accepted = 0;
  let dismissed = 0;
  let untriaged = 0;
  for (const f of findings) {
    if (f.source === 'studio' && f.acceptedAt !== null) accepted++;
    else if (f.source === 'studio' && f.dismissedAt !== null) dismissed++;
    else untriaged++;
  }
  return { accepted, dismissed, untriaged };
}

// ---------------------------------------------------------------------------
// Tasks and comparability (CI-AC33, Q22)
// ---------------------------------------------------------------------------

/** "owner/name#123", or null when the run's repository or PR number is unknown. */
export function taskKey(repo: string | null, prNumber: number | null): string | null {
  return repo && prNumber !== null ? `${repo}#${prNumber}` : null;
}

/** Distinct (repository, PR) tasks of local and CI runs alike. */
export function taskSet(runs: Pick<StatsRun, 'repo' | 'prNumber'>[]): Set<string> {
  const tasks = new Set<string>();
  for (const r of runs) {
    const key = taskKey(r.repo, r.prNumber);
    if (key) tasks.add(key);
  }
  return tasks;
}

/**
 * Determine if agents are comparable based on their task sets.
 * Agents are NOT comparable if they reviewed different sets of (repo, pr) pairs.
 * Returns { comparable: bool, sharedCount: int, perAgentCounts: { agentId, count }[] }
 */
export function checkComparability(
  agentTaskSets: Array<{
    agentId: string;
    tasks: Set<string>; // "repo#pr" keys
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

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

/**
 * Zero-fill a day series over the `windowDays` UTC days ending on `now`'s day.
 * Returns array of { label (YYYY-MM-DD), value } from oldest to newest.
 */
export function daySeriesFilled(
  points: Array<{ label: string; value: number }>,
  windowDays: number,
  now: Date = new Date(),
): StatPoint[] {
  const startDate = new Date(utcDayStart(now).getTime() - (windowDays - 1) * DAY_MS);
  const pointMap = new Map(points.map((p) => [p.label, p.value]));
  const result: StatPoint[] = [];

  for (let i = 0; i < windowDays; i++) {
    const label = new Date(startDate.getTime() + i * DAY_MS).toISOString().substring(0, 10);
    result.push({ label, value: pointMap.get(label) ?? 0 });
  }

  return result;
}

/** Runs per UTC day (YYYY-MM-DD), zero-filled over the period. */
export function runsByDay(runs: Pick<StatsRun, 'ranAt'>[], windowDays: number, now: Date): StatPoint[] {
  const perDay = new Map<string, number>();
  for (const r of runs) {
    const label = r.ranAt.toISOString().substring(0, 10);
    perDay.set(label, (perDay.get(label) ?? 0) + 1);
  }
  return daySeriesFilled(Array.from(perDay, ([label, value]) => ({ label, value })), windowDays, now);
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

  for (let i = 0; i < WEEKLY_BARS; i++) {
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
 * UTC Monday-start week index (0-5) for a date, where week 5 = the current
 * week and week 0 = five weeks earlier. Older dates clamp to 0, future ones to 5.
 */
export function getWeekNumber(date: Date, now: Date = new Date()): number {
  const weeksBack = Math.floor((utcWeekStart(now).getTime() - utcWeekStart(date).getTime()) / WEEK_MS);
  return Math.min(Math.max(WEEKLY_BARS - 1 - weeksBack, 0), WEEKLY_BARS - 1);
}

type Severity = 'CRITICAL' | 'WARNING' | 'SUGGESTION';
const SEVERITIES: readonly Severity[] = ['CRITICAL', 'WARNING', 'SUGGESTION'];

function severityOf(raw: string): Severity | null {
  const s = raw.toUpperCase();
  return (SEVERITIES as readonly string[]).includes(s) ? (s as Severity) : null;
}

export function findingsBySeverity(findings: Pick<StatsFinding, 'severity'>[]): Record<Severity, number> {
  const out: Record<Severity, number> = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of findings) {
    const s = severityOf(f.severity);
    if (s) out[s]++;
  }
  return out;
}

/** Findings per severity for the six weekly bars; findings older than w1 or in the future are left out. */
export function findingsByWeek(findings: Pick<StatsFinding, 'severity' | 'at'>[], now: Date) {
  const weeksStart = utcWeekStart(now).getTime() - (WEEKLY_BARS - 1) * WEEK_MS;
  const buckets = new Map<number, { weekNumber: number } & Record<Severity, number>>();
  for (const f of findings) {
    const s = severityOf(f.severity);
    if (!s || f.at.getTime() < weeksStart || f.at.getTime() > now.getTime()) continue;
    const weekNumber = getWeekNumber(f.at, now);
    const bucket = buckets.get(weekNumber) ?? { weekNumber, CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
    bucket[s]++;
    buckets.set(weekNumber, bucket);
  }
  return weekSeriesFilled([...buckets.values()]);
}

/** Finding counts per category, largest first (counts, never currency — CI-AC28). */
export function findingsByCategory(findings: Pick<StatsFinding, 'category'>[]): Array<{ category: string; count: number }> {
  const counts = new Map<string, number>();
  for (const f of findings) counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
  return Array.from(counts, ([category, count]) => ({ category, count })).sort(
    (a, b) => b.count - a.count || a.category.localeCompare(b.category),
  );
}

// ---------------------------------------------------------------------------
// Cost and latency (CI-AC32)
// ---------------------------------------------------------------------------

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
  const known = costValues.filter((c): c is number => c !== null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length;
}

/**
 * Calculate average latency per run, excluding null values.
 * Returns null if no runs have known latency.
 */
export function averageLatency(latencyValues: (number | null)[]): number | null {
  const known = latencyValues.filter((l): l is number => l !== null);
  return known.length === 0 ? null : Math.round(known.reduce((a, b) => a + b, 0) / known.length);
}

/** Sum of the known values; null when none is known (an unknown cost is never $0). */
export function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0);
}

/**
 * Known cost per agent, with every run whose agent no longer exists merged into
 * one `deletedLabel` slice (CI-AC32). Runs of unknown cost are left out; sorted by USD, largest first,
 * then by label.
 */
export function costByAgent(
  runs: Pick<StatsRun, 'agentId' | 'costUsd'>[],
  agentNames: ReadonlyMap<string, string>,
  deletedLabel: string,
): Array<{ label: string; usd: number }> {
  const byLabel = new Map<string, number>();
  for (const r of runs) {
    if (r.costUsd === null) continue;
    const name = r.agentId !== null ? agentNames.get(r.agentId) : undefined;
    const label = name ?? deletedLabel;
    byLabel.set(label, (byLabel.get(label) ?? 0) + r.costUsd);
  }
  return Array.from(byLabel, ([label, usd]) => ({ label, usd })).sort(
    (a, b) => b.usd - a.usd || a.label.localeCompare(b.label),
  );
}

/** Known cost per model; runs without a model go to `unknownLabel`. */
export function costByModel(
  runs: Pick<StatsRun, 'model' | 'costUsd'>[],
  unknownLabel: string,
): Array<{ label: string; usd: number }> {
  const byLabel = new Map<string, number>();
  for (const r of runs) {
    if (r.costUsd === null) continue;
    const label = r.model && r.model.trim() !== '' ? r.model : unknownLabel;
    byLabel.set(label, (byLabel.get(label) ?? 0) + r.costUsd);
  }
  return Array.from(byLabel, ([label, usd]) => ({ label, usd })).sort(
    (a, b) => b.usd - a.usd || a.label.localeCompare(b.label),
  );
}

// ---------------------------------------------------------------------------
// Top lists (CI-AC28)
// ---------------------------------------------------------------------------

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
 * Top N by share of runs: each item's share is (runs that used it) ÷ (all runs
 * in the window), so shares do not sum to 1 when a run uses several skills.
 */
export function topByRunShare(items: UsageCount[], totalRuns: number, n: number): Array<{ label: string; share: number }> {
  if (totalRuns <= 0) return [];
  return items
    .filter((i) => i.runs > 0)
    .map((i) => ({ label: i.label, share: Math.min(1, i.runs / totalRuns) }))
    .sort((a, b) => b.share - a.share || a.label.localeCompare(b.label))
    .slice(0, n);
}

/** Memory text as shown in "Most-pulled memory" (≤ 120 chars). */
export function memoryLabel(text: string): string {
  return text.length > TOP_MEMORY_TEXT_MAX ? text.slice(0, TOP_MEMORY_TEXT_MAX) : text;
}

/** Tokens of a run, null when either side is unknown. */
export function runTokens(run: Pick<StatsRun, 'tokensIn' | 'tokensOut'>): number | null {
  return run.tokensIn !== null && run.tokensOut !== null ? run.tokensIn + run.tokensOut : null;
}
