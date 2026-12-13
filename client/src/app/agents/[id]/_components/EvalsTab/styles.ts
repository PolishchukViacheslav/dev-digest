import type { CSSProperties } from "react";

/** Co-located styles for the Evals tab. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 20, maxWidth: 960 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  subtitle: { margin: "2px 0 0", fontSize: 12, color: "var(--text-tertiary)" } satisfies CSSProperties,
  link: { fontSize: 13, color: "var(--accent)" } satisfies CSSProperties,
  muted: { fontSize: 12, color: "var(--text-tertiary)", margin: 0 } satisfies CSSProperties,
  casesHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  casesTitle: { display: "flex", alignItems: "baseline", gap: 10 } satisfies CSSProperties,
  runBox: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  status: { display: "flex", alignItems: "center", gap: 6, width: 90, flexShrink: 0, fontSize: 12 } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  name: { fontSize: 13, fontWeight: 500, display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  expects: { fontSize: 12, color: "var(--text-tertiary)", marginTop: 2 } satisfies CSSProperties,
  actions: { display: "flex", gap: 6 } satisfies CSSProperties,
  error: { fontSize: 12, color: "var(--danger)", margin: 0 } satisfies CSSProperties,
  form: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
