import type { CSSProperties } from "react";
import { PANEL_WIDTH, VIEWPORT_MARGIN } from "./constants";
import type { PanelPosition } from "./helpers";

/** Co-located styles for the AgentPicker. */
export const s = {
  root: { display: "inline-block" } satisfies CSSProperties,
  panel: (pos: PanelPosition): CSSProperties => ({
    position: "fixed",
    ...pos,
    zIndex: 60,
    width: PANEL_WIDTH,
    maxHeight: `calc(100vh - ${VIEWPORT_MARGIN * 2}px)`,
    overflowY: "auto",
    padding: 12,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 9,
    boxShadow: "var(--shadow-modal)",
    outline: "none",
  }),
  header: { display: "flex", alignItems: "center", gap: 10, marginBottom: 10 } satisfies CSSProperties,
  title: { flex: 1, fontSize: 13, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  linkBtn: {
    padding: 0,
    border: "none",
    background: "none",
    font: "inherit",
    fontSize: 12,
    color: "var(--accent-text)",
    cursor: "pointer",
  } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 2, marginBottom: 12 } satisfies CSSProperties,
  row: { padding: "6px 2px" } satisfies CSSProperties,
  rowLabel: { display: "flex", flex: 1, alignItems: "center", gap: 8, minWidth: 0 } satisfies CSSProperties,
  agentName: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  estimate: { fontSize: 12, color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-muted)", padding: "6px 2px", marginBottom: 12 } satisfies CSSProperties,
  warn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "var(--text-secondary)",
    marginBottom: 10,
  } satisfies CSSProperties,
  footer: { display: "flex", flexDirection: "column", gap: 10, alignItems: "stretch" } satisfies CSSProperties,
  configure: {
    textAlign: "center",
    fontSize: 12,
    color: "var(--text-secondary)",
    textDecoration: "underline",
  } satisfies CSSProperties,
} as const;
