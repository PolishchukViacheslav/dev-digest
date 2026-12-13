import type { IconName } from "@devdigest/ui";
import type { EvalCaseStatus } from "@devdigest/shared";

/** Status icon + colour per last outcome of a case. */
export const OUTCOME_ICON = {
  passed: { icon: "CheckCircle", color: "var(--success)" },
  failed: { icon: "XCircle", color: "var(--danger)" },
  errored: { icon: "AlertTriangle", color: "var(--warning)" },
} as const satisfies Record<EvalCaseStatus, { icon: IconName; color: string }>;

/** `startRun` HTTP status → `evalsTab.runError.*` key. */
export const RUN_ERROR_BY_STATUS = { 409: "running", 422: "no_cases", 500: "config_error" } as const;
