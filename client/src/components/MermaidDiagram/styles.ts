import type { CSSProperties } from "react";

export const s = {
  /** Hidden until mermaid has rendered the SVG into it. */
  diagram: (visible: boolean): CSSProperties => ({
    display: visible ? "flex" : "none",
    justifyContent: "center",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: 12,
    overflowX: "auto",
  }),
} as const;
