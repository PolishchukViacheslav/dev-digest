import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";

export type Tone = "ok" | "warn" | "crit" | "muted";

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
