import type { CSSProperties } from "react";

export const s = {
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", minHeight: 320 } satisfies CSSProperties,
  left: {
    padding: 20,
    display: "flex",
    flexDirection: "column",
    gap: 16,
    borderRight: "1px solid var(--border)",
    minWidth: 0,
  } satisfies CSSProperties,
  right: { padding: 20, display: "flex", flexDirection: "column", gap: 12, minWidth: 0 } satisfies CSSProperties,
  centered: { padding: 24, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  draftRow: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  alert: {
    padding: "10px 12px",
    borderRadius: 7,
    fontSize: 13,
    color: "var(--crit)",
    background: "var(--crit-bg)",
    border: "1px solid var(--crit)",
  } satisfies CSSProperties,
  notice: {
    padding: "10px 12px",
    borderRadius: 7,
    fontSize: 13,
    color: "var(--text-secondary)",
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  link: { color: "var(--accent)", fontSize: 13 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--crit)" } satisfies CSSProperties,
  warnings: { margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
