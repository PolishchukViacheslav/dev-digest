import type { CSSProperties } from "react";

/** Co-located styles for the eval cases panel and its rows (mockups 5 and 7). */
export const s = {
  section: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 16, fontWeight: 600 } satisfies CSSProperties,
  buttons: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  error: { fontSize: 12, color: "var(--crit)", margin: 0 } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "12px 14px",
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  status: { display: "inline-flex", flexShrink: 0, width: 18, justifyContent: "center" } satisfies CSSProperties,
  spin: { animation: "ddspin 1s linear infinite" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 } satisfies CSSProperties,
  name: {
    fontSize: 13.5,
    fontWeight: 600,
    color: "var(--text-primary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  expects: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 2, flexShrink: 0 } satisfies CSSProperties,
  rowError: { fontSize: 12, color: "var(--crit)", margin: 0 } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
  confirmBody: { padding: "18px 24px" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  loadError: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
} as const;
