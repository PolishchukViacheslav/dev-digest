import type { LogLine } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { eventsToLog } from "../../helpers";
import { TABS, type TraceTab } from "./constants";

/** Map a persisted trace's log to the LiveLogStream LogLine shape. */
export function traceLog(trace: RunTrace | undefined): LogLine[] {
  return trace ? eventsToLog(trace.log) : [];
}

/** A Tabs key as a TraceTab (the drawer only renders its own tabs, so anything else means the trace). */
export function toTraceTab(key: string): TraceTab {
  return TABS.find((tab) => tab === key) ?? "trace";
}

/** Seconds-formatted duration. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
