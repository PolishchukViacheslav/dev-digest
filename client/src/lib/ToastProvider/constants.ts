import type { ToastKind } from "../toast";

/** How long a toast stays before it dismisses itself (ms). */
export const TOAST_DURATION_MS = 4000;

export interface ToastTone {
  bg: string;
  border: string;
  icon: string;
}

/** Colours and glyph per toast kind. */
export const TOAST_TONE = {
  success: { bg: "var(--ok-bg)", border: "var(--ok)", icon: "✓" },
  error: { bg: "var(--crit-bg)", border: "var(--crit)", icon: "✕" },
  info: { bg: "var(--bg-elevated)", border: "var(--border-strong)", icon: "ℹ" },
} as const satisfies Record<ToastKind, ToastTone>;
