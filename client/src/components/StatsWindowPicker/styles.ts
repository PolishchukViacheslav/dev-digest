import type { CSSProperties } from "react";
import { PANEL_WIDTH } from "./constants";
import type { PanelPosition } from "./helpers";

export const s = {
  root: { display: "inline-block", position: "relative" } satisfies CSSProperties,
  panel: (pos: PanelPosition): CSSProperties => ({
    position: "fixed",
    ...pos,
    zIndex: 60,
    width: PANEL_WIDTH,
    padding: 8,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 9,
    boxShadow: "var(--shadow-modal)",
    outline: "none",
  }),
  option: (checked: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    padding: "7px 10px",
    border: "none",
    borderRadius: 6,
    background: checked ? "var(--bg-hover)" : "transparent",
    color: "var(--text-primary)",
    font: "inherit",
    fontSize: 13,
    fontWeight: checked ? 600 : 500,
    textAlign: "left",
    cursor: "pointer",
  }),
  form: { display: "flex", flexDirection: "column", gap: 10, padding: 4 } satisfies CSSProperties,
  field: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  input: {
    padding: "6px 8px",
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--bg-surface)",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
    font: "inherit",
  } satisfies CSSProperties,
  rule: { fontSize: 12, color: "var(--crit)", minHeight: 16, margin: 0 } satisfies CSSProperties,
  actions: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
