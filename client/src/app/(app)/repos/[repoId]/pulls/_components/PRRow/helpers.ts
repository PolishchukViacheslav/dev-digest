/** Pure helpers for a PR list row. */
import type { PrMeta } from "@devdigest/shared";
import { SIZE_MEDIUM_MAX, SIZE_SMALL_MAX, type SizeInfo } from "./constants";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/** Bucket a PR into S/M/L by total changed lines. */
export function sizeOf(pr: Pick<PrMeta, "additions" | "deletions">): SizeInfo {
  const lines = pr.additions + pr.deletions;
  const size = lines < SIZE_SMALL_MAX ? "S" : lines < SIZE_MEDIUM_MAX ? "M" : "L";
  return { size, lines };
}

/** Compact relative time for the list's UPDATED column (e.g. "3h", "2d"), counted back from `now`
 *  (epoch ms; the list passes the time it was fetched, so rendering stays pure). */
export function relativeTime(iso: string | null | undefined, now: number): string {
  if (!iso) return "—";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "—";
  const m = Math.max(0, Math.round((now - then) / MS_PER_MINUTE));
  if (m < 1) return "now";
  if (m < MINUTES_PER_HOUR) return `${m}m`;
  const h = Math.round(m / MINUTES_PER_HOUR);
  if (h < HOURS_PER_DAY) return `${h}h`;
  return `${Math.round(h / HOURS_PER_DAY)}d`;
}
