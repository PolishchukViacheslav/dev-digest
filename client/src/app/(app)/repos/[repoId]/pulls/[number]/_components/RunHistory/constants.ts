import type { IconName } from "@devdigest/ui";

/** A timeline run's outcome: its badge colours, icon and i18n label key (under `prReview.runStatus`). */
export const OUTCOME = {
  running: { color: "var(--accent)", bg: "var(--accent-bg)", icon: "RefreshCw" },
  error: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  cancelled: { color: "var(--text-muted)", bg: "var(--bg-hover)", icon: "X" },
  rejected: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  reviewed: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "MessageSquare" },
  approved: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
} as const satisfies Record<string, { color: string; bg: string; icon: IconName }>;

export type Outcome = keyof typeof OUTCOME;
