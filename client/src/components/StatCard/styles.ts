import type { CSSProperties } from "react";

export const s = {
  card: {
    flex: 1,
    minWidth: 0,
    padding: 15,
    borderRadius: 9,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  labelRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 32,
  } satisfies CSSProperties,
  label: {
    fontSize: 11,
    fontWeight: 600,
    color: "var(--text-muted)",
    letterSpacing: "0.03em",
  } satisfies CSSProperties,
  valueRow: {
    display: "flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  } satisfies CSSProperties,
  value: { fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  suffix: { fontSize: 15, color: "var(--text-muted)" } satisfies CSSProperties,
  delta: (color: string): CSSProperties => ({ fontSize: 12, fontWeight: 600, color }),
  deltaNone: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)" } satisfies CSSProperties,
  spark: { margin: "8px 0 0" } satisfies CSSProperties,
  footer: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    marginTop: 8,
    fontSize: 11.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
} as const;
