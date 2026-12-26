import type { CiFailOn, CiInstallationStatus } from "@devdigest/shared";

/** The agent's CI run history on the CI tab: the 20 newest runs, no pagination (decision Q24). */
export const HISTORY_LIMIT = 20;

/** "Fail CI on" segments in design order. `any` (set in Config) has no segment (decision Q19). */
export const FAIL_ON_OPTIONS = ["critical", "warning", "never"] as const satisfies readonly CiFailOn[];

/** Badge colours of an installation status. */
export const INSTALL_STATUS_TONE = {
  active: { c: "var(--ok)", bg: "var(--ok-bg)" },
  pr_open: { c: "var(--accent-text)", bg: "var(--accent-bg)" },
  pr_closed: { c: "var(--warn)", bg: "var(--warn-bg)" },
  manual: { c: "var(--text-secondary)", bg: "var(--bg-hover)" },
} as const satisfies Record<CiInstallationStatus, { c: string; bg: string }>;

/** Installation statuses that count as "Active in N repos" (CI-AC22): merged setup PR or manual. */
export const ACTIVE_STATUSES: readonly CiInstallationStatus[] = ["active", "manual"];
