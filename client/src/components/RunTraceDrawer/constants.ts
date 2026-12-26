/** Constants for the Run Trace + Live Log drawer (A5). */

import type { Severity } from "@devdigest/shared";

/** Drawer width (px). */
export const DRAWER_WIDTH = 720;

/** Live-log stream viewport height (px). */
export const LOG_HEIGHT = 420;

/** How long the "Copied" confirmation stays on the copy buttons (ms). */
export const RAW_COPIED_MS = 1500;
export const PROMPT_COPIED_MS = 1200;

/** Tab keys (Trace / Live log). */
export const TABS = ["trace", "log"] as const;
export type TraceTab = (typeof TABS)[number];

/** Prompt-assembly block accent colours (by leg). */
export const PROMPT_COLORS = {
  system: "var(--text-muted)",
  skills: "var(--accent)",
  memory: "var(--warn)",
  repoMap: "var(--accent)",
  specs: "var(--text-secondary)",
  callers: "var(--warn)",
  user: "var(--ok)",
} as const;

/** Severity badge colours in the trace (Findings and Suppressed sections). */
export const SEVERITY_COLOR = {
  CRITICAL: "var(--crit)",
  WARNING: "var(--warn)",
  SUGGESTION: "var(--accent)",
} as const satisfies Record<Severity, string>;
