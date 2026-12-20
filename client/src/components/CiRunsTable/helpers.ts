import type { CiRefreshResult } from "@devdigest/shared";
import { GITHUB_URL_PREFIX } from "./constants";

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A run's time as `YYYY-MM-DD HH:mm` in the viewer's time zone (design CI Runs "Timestamp"). */
export function formatRunTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Duration in seconds (`7s`), or null when unknown or zero (shown as "—"). */
export function formatDurationS(seconds: number | null): string | null {
  return seconds ? `${seconds}s` : null;
}

/** USD cost: two decimals (`$0.07`), three under a cent so cheap runs don't read `$0.00`; null when unknown. */
export function formatCiCost(usd: number | null): string | null {
  if (usd == null || !Number.isFinite(usd)) return null;
  return usd > 0 && usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

/** The Actions-run link, only when it points at GitHub (it is copied from the GitHub API at ingest). */
export function safeActionsUrl(url: string): string | null {
  return url.startsWith(GITHUB_URL_PREFIX) ? url : null;
}

/** Skip reasons of a refresh with a non-zero count, in display order. */
export function skippedReasons(
  result: CiRefreshResult,
): { reason: keyof CiRefreshResult["skipped"]; count: number }[] {
  const order: (keyof CiRefreshResult["skipped"])[] = [
    "rejected",
    "artifact_missing",
    "artifact_expired",
    "github_error",
  ];
  return order.map((reason) => ({ reason, count: result.skipped[reason] })).filter((r) => r.count > 0);
}
