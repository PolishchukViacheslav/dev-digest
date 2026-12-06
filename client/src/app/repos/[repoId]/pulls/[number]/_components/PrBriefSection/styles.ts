import type { CSSProperties } from "react";

export const s = {
  section: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  header: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  summary: {
    margin: 0,
    fontSize: 15,
    lineHeight: 1.55,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  stale: {
    fontSize: 13,
    color: "var(--warn)",
    border: "1px solid var(--warn)",
    borderRadius: 8,
    background: "var(--warn-bg, var(--bg-hover))",
    padding: "8px 12px",
  } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  error: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    fontSize: 13,
    color: "var(--crit)",
  } satisfies CSSProperties,
  errorLink: { color: "var(--accent-text)" } satisfies CSSProperties,
  // Two columns while there is room (each at least 420px), one column below that.
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
    gap: 16,
    alignItems: "start",
  } satisfies CSSProperties,
  column: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 } satisfies CSSProperties,
  missing: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  blockTitle: {
    margin: "0 0 6px",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  note: {
    fontSize: 12,
    color: "var(--text-muted)",
    border: "1px dashed var(--border)",
    borderRadius: 8,
    padding: "8px 12px",
  } satisfies CSSProperties,
  noteList: { margin: "4px 0 0", paddingLeft: 18 } satisfies CSSProperties,
} as const;
