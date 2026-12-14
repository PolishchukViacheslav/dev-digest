import type { IconName } from "@devdigest/ui";
import type { EvalCaseStatus } from "@devdigest/shared";

/** Icon and colour tokens per case outcome; the text always carries the outcome too, never colour alone. */
export const CASE_STATUS_TONE = {
  passed: { icon: "CheckCircle", color: "var(--ok)", bg: "var(--ok-bg)" },
  failed: { icon: "XCircle", color: "var(--crit)", bg: "var(--crit-bg)" },
  errored: { icon: "AlertTriangle", color: "var(--warn)", bg: "var(--warn-bg)" },
} as const satisfies Record<EvalCaseStatus, { icon: IconName; color: string; bg: string }>;
