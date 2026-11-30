/** Pure helpers for the PR list and, through this parent route, the PR detail page. */
import type { FindingRecord, PrMeta, Severity } from "@devdigest/shared";
import {
  DEFAULT_PULL_SORT,
  LOW_CONFIDENCE_THRESHOLD,
  PULL_SORTS,
  type PullSort,
  SEVERITY_LEVELS,
  SEVERITY_ORDER,
} from "./constants";

export type SeverityCounts = Record<Severity, number>;

/** Drop low-confidence findings when `hideLow` is on; otherwise return the list as is. */
export function confidentFindings(findings: FindingRecord[], hideLow: boolean): FindingRecord[] {
  return hideLow ? findings.filter((f) => f.confidence >= LOW_CONFIDENCE_THRESHOLD) : findings;
}

/** Number of findings per severity level; every level is present (0 when absent). */
export function countBySeverity(findings: FindingRecord[]): SeverityCounts {
  const counts = Object.fromEntries(SEVERITY_LEVELS.map((sev) => [sev, 0])) as SeverityCounts;
  for (const f of findings) {
    if (f.severity in counts) counts[f.severity] += 1;
  }
  return counts;
}

/** Optionally drop low-confidence findings, keep only one severity, and sort by severity. */
export function visibleFindings(
  findings: FindingRecord[],
  hideLow: boolean,
  severity: Severity | null = null,
): FindingRecord[] {
  let shown = confidentFindings(findings, hideLow);
  if (severity) shown = shown.filter((f) => f.severity === severity);
  return [...shown].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Format a finding's line range ("11" when single-line, else "11-15"). */
export function lineLabel(f: Pick<FindingRecord, "start_line" | "end_line">): string {
  return f.start_line === f.end_line ? `${f.start_line}` : `${f.start_line}-${f.end_line}`;
}

/** Epoch ms of an ISO date for sorting; missing or unparseable dates give 0 (they sort as oldest). */
export function toEpochMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/** The sort order named by `?sort=`, or the default one for a missing or unknown value. */
export function toPullSort(raw: string | null | undefined): PullSort {
  return PULL_SORTS.find((sort) => sort === raw) ?? DEFAULT_PULL_SORT;
}

/**
 * The PR list as shown: PRs with the `status` filter ("all" keeps every one) whose title or number
 * contains `query` (case-insensitive), ordered by last update.
 */
export function visiblePulls<P extends Pick<PrMeta, "status" | "title" | "number" | "updated_at">>(
  pulls: P[],
  { status, query, sort }: { status: string; query: string; sort: PullSort },
): P[] {
  const q = query.trim().toLowerCase();
  return pulls
    .filter((p) => status === "all" || p.status === status)
    .filter((p) => !q || p.title.toLowerCase().includes(q) || String(p.number).includes(q))
    .sort((a, b) => {
      const ta = toEpochMs(a.updated_at);
      const tb = toEpochMs(b.updated_at);
      return sort === "oldest" ? ta - tb : tb - ta;
    });
}
