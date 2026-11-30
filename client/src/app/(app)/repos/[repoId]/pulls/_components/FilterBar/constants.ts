import type { PrStatus } from "@devdigest/shared";

/** Filter chips: status key (also the i18n label key under `list.filter`), in display order. */
export const STATUS_FILTERS = [
  "all",
  "needs_review",
  "reviewed",
  "stale",
] as const satisfies readonly (PrStatus | "all")[];
