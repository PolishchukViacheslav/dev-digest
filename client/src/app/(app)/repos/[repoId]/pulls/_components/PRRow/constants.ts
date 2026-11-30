/** Line-count thresholds for the S/M/L size bucket. */
export const SIZE_SMALL_MAX = 100;
export const SIZE_MEDIUM_MAX = 400;

/** Size bucket → colour token. */
export const SIZE_COLOR = {
  S: "var(--ok)",
  M: "var(--warn)",
  L: "var(--crit)",
} as const satisfies Record<string, string>;

export type PrSize = keyof typeof SIZE_COLOR;
export type SizeInfo = { size: PrSize; lines: number };
