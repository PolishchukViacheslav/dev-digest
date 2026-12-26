import type { CiRunStatus } from "@devdigest/shared";
import type { Severity } from "@devdigest/ui";

/** Badge colours of a CI run status (design `CI_STATUS`): green, grey, red. */
export const CI_RUN_STATUS_TONE = {
  succeeded: { c: "var(--ok)", bg: "var(--ok-bg)" },
  no_findings: { c: "var(--text-secondary)", bg: "var(--bg-hover)" },
  failed: { c: "var(--crit)", bg: "var(--crit-bg)" },
} as const satisfies Record<CiRunStatus, { c: string; bg: string }>;

/** Findings cell order and the contract field each severity reads. */
export const FINDING_SEVERITIES = [
  { key: "critical", severity: "CRITICAL" },
  { key: "warning", severity: "WARNING" },
  { key: "suggestion", severity: "SUGGESTION" },
] as const satisfies readonly { key: "critical" | "warning" | "suggestion"; severity: Severity }[];

/** Only links to GitHub itself are rendered as the Actions-run link. */
export const GITHUB_URL_PREFIX = "https://github.com/";
