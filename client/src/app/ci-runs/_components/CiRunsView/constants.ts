import type { CiRunStatus } from "@devdigest/shared";

/** CI Runs periods in days; 7 is the default and stays out of the URL (decision Q14). */
export const RUN_PERIODS = [7, 30, 90] as const;
export type RunPeriod = (typeof RUN_PERIODS)[number];
export const DEFAULT_PERIOD: RunPeriod = 7;

export const RUN_STATUSES = ["succeeded", "no_findings", "failed"] as const satisfies readonly CiRunStatus[];

/** Sources present in ingested runs: only GitHub Actions runs are ingested (decision Q1). */
export const RUN_SOURCES = ["gha"] as const;

/** Auto-refresh period while the page is visible (decision Q13). */
export const AUTO_REFRESH_MS = 60_000;

/** URL search params of the filters. */
export const FILTER_PARAMS = ["days", "agent", "repo", "status", "source"] as const;
