import type { LogLine } from "@devdigest/ui";
import type { RunTrace, SpecRead, SpecReadStatus } from "@devdigest/shared";

interface RawEvent {
  t: string;
  kind: string;
  msg: string;
}

/** Map run-bus events to the LiveLogStream LogLine shape. */
export function eventsToLog(events: RawEvent[]): LogLine[] {
  return events.map((e) => ({ t: e.t, k: e.kind as LogLine["k"], m: e.msg }));
}

/** Map a persisted trace's log to the LiveLogStream LogLine shape. */
export function traceLog(trace: RunTrace | undefined): LogLine[] {
  return trace?.log.map((l) => ({ t: l.t, k: l.kind as LogLine["k"], m: l.msg })) ?? [];
}

/** Seconds-formatted duration. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** A `specs_read` entry in one shape: legacy traces stored the bare path string. */
export interface SpecReadView {
  path: string;
  tokens: number | null;
  status: SpecReadStatus | null;
}

export function toSpecReadView(entry: SpecRead | string): SpecReadView {
  return typeof entry === "string" ? { path: entry, tokens: null, status: null } : entry;
}

/** Badge colours per status: injected = ok, partly/over budget = warn, nothing injected = muted/error. */
export const SPEC_STATUS_TONE = {
  used: { color: "var(--ok)", bg: "var(--ok-bg)" },
  truncated: { color: "var(--warn)", bg: "var(--warn-bg)" },
  over_budget: { color: "var(--warn)", bg: "var(--warn-bg)" },
  skipped_missing: { color: "var(--text-muted)", bg: undefined },
  unreadable: { color: "var(--danger)", bg: "var(--danger-bg)" },
} satisfies Record<SpecReadStatus, { color: string; bg: string | undefined }>;

/** Kept / total of a grounding result string such as "2/3 passed"; null when it has another shape. */
export function parseGrounding(grounding: string): { kept: number; total: number } | null {
  const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(grounding);
  return m ? { kept: Number(m[1]), total: Number(m[2]) } : null;
}
