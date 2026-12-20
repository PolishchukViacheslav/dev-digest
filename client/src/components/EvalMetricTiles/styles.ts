import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", gap: 12, margin: 0, flexWrap: "wrap" } satisfies CSSProperties,
  tile: {
    flex: "1 1 140px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    padding: 14,
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minWidth: 0,
  } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  value: { fontSize: 24, fontWeight: 700, color: "var(--text-primary)", margin: 0 } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  deltaUp: { fontSize: 12, fontWeight: 600, color: "var(--ok)", margin: 0 } satisfies CSSProperties,
  deltaDown: { fontSize: 12, fontWeight: 600, color: "var(--crit)", margin: 0 } satisfies CSSProperties,
  deltaFlat: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
} as const;
