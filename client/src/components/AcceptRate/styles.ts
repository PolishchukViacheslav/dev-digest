import type { CSSProperties } from "react";

export const s = {
  row: {
    display: "inline-flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    columnGap: 6,
  } satisfies CSSProperties,
  value: (color: string): CSSProperties => ({ color, fontWeight: 600, whiteSpace: "nowrap" }),
  fraction: {
    fontSize: 12,
    fontWeight: 400,
    letterSpacing: 0,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  none: { color: "var(--text-muted)", fontWeight: 600, whiteSpace: "nowrap" } satisfies CSSProperties,
  badge: {
    fontSize: 10.5,
    fontWeight: 600,
    lineHeight: 1.4,
    padding: "0 6px",
    borderRadius: 999,
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
    background: "var(--bg-hover)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  basedOn: { fontSize: 11.5, color: "var(--text-muted)", fontWeight: 400 } satisfies CSSProperties,
} as const;
