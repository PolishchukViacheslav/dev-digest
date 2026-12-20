import type { CSSProperties } from "react";

export const s = {
  inline: {
    display: "inline-flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    columnGap: 6,
  } satisfies CSSProperties,
  stacked: { display: "inline-flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  valueRow: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  value: (color: string): CSSProperties => ({ color, fontWeight: 600 }),
  none: { color: "var(--text-muted)", fontWeight: 600 } satisfies CSSProperties,
  separator: { color: "var(--text-muted)" } satisfies CSSProperties,
  denominator: { fontSize: 11.5, color: "var(--text-muted)", fontWeight: 400 } satisfies CSSProperties,
} as const;
