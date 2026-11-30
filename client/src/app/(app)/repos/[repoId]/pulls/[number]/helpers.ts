/** Pure helpers for the PR detail page and its components. */
import type { RunLogLine } from "@devdigest/shared";
import type { LogLine } from "@devdigest/ui";
import { DEFAULT_PR_TAB, PR_TABS, type PrTab, SHORT_SHA_LENGTH } from "./constants";

/** The PR number in a route segment: digits only, else null (it can't match a PR). */
export function toPrNumber(segment: string): number | null {
  return /^\d+$/.test(segment) ? Number(segment) : null;
}

/** The tab named by `?tab=`, or the default one for a missing or unknown value. */
export function toPrTab(raw: string | null | undefined): PrTab {
  return PR_TABS.find((tab) => tab === raw) ?? DEFAULT_PR_TAB;
}

/** Map run-bus events (live RunEvents or a trace's persisted log) to the LiveLogStream LogLine shape. */
export function eventsToLog(events: RunLogLine[]): LogLine[] {
  return events.map((e) => ({ t: e.t, k: e.kind, m: e.msg }));
}

/** A commit sha in short form, or "—" when there is none. */
export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, SHORT_SHA_LENGTH) : "—";
}
