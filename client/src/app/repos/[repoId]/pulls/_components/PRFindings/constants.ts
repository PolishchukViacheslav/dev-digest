import type { PrMeta, Severity } from "@devdigest/shared";

/** FINDINGS column: severity → its PrMeta count field, in display order. */
export const FINDINGS_FIELDS = [
  { sev: "CRITICAL", field: "findings_critical" },
  { sev: "WARNING", field: "findings_warning" },
  { sev: "SUGGESTION", field: "findings_suggestion" },
] as const satisfies readonly { sev: Severity; field: keyof PrMeta }[];

/** Gap between the FINDINGS trigger and the popover card. */
export const POPOVER_GAP = 6;

/** Minimum distance between the popover card and the viewport edge. */
export const VIEWPORT_MARGIN = 16;

/** Hover intent before the popover opens (a pointer sweeping past a row doesn't open it). */
export const HOVER_OPEN_DELAY_MS = 150;

/** Grace period after leaving trigger/card, so the pointer can cross the gap between them. */
export const HOVER_CLOSE_DELAY_MS = 150;
