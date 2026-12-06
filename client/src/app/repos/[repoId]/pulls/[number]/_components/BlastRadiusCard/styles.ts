import type { CSSProperties } from "react";

export const s = {
  body: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  error: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    fontSize: 13,
    color: "var(--crit)",
  } satisfies CSSProperties,
  stats: { display: "flex", flexWrap: "wrap", gap: 20, margin: 0 } satisfies CSSProperties,
  stat: { display: "flex", alignItems: "baseline", gap: 6 } satisfies CSSProperties,
  statValue: { fontSize: 20, fontWeight: 700, color: "var(--text-primary)", margin: 0 } satisfies CSSProperties,
  statLabel: { fontSize: 12, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  row: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "10px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } satisfies CSSProperties,
  rowHeader: { display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 10 } satisfies CSSProperties,
  symbol: { fontSize: 13, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  declFile: { fontSize: 12, color: "var(--text-muted)", wordBreak: "break-all" } satisfies CSSProperties,
  count: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  callers: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  } satisfies CSSProperties,
  caller: { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8, fontSize: 13 } satisfies CSSProperties,
  plainLocation: { fontSize: 13, color: "var(--text-secondary)", wordBreak: "break-all" } satisfies CSSProperties,
  callerName: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 } satisfies CSSProperties,
  chipsLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
} as const;

export const DEGRADED_TONE = { color: "var(--warn)", bg: "var(--warn-bg, var(--bg-hover))" } as const;
