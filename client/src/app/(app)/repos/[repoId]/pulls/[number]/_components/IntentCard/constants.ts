import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";

export type Tone = "ok" | "warn" | "crit" | "muted";

/** Badge colours per tone. */
export const TONE_COLOR = {
  ok: { color: "var(--ok)", bg: "var(--ok-bg, var(--bg-hover))" },
  warn: { color: "var(--warn)", bg: "var(--warn-bg, var(--bg-hover))" },
  crit: { color: "var(--crit)", bg: "var(--crit-bg, var(--bg-hover))" },
  muted: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
} as const satisfies Record<Tone, { color: string; bg: string }>;

export const CONFIDENCE_TONE = {
  high: "ok",
  medium: "warn",
  low: "crit",
} as const satisfies Record<IntentConfidence, Tone>;

export const SOURCE_STATUS_TONE = {
  used: "ok",
  truncated: "warn",
  empty: "muted",
  skipped: "muted",
  unreachable: "crit",
} as const satisfies Record<IntentSourceStatus, Tone>;
