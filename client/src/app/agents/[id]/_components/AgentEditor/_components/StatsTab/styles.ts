import type { CSSProperties } from "react";

const td: CSSProperties = {
  padding: "10px 14px",
  borderBottom: "1px solid var(--border)",
  verticalAlign: "middle",
};

/** Styles of the agent editor Stats tab (design §9, screen_agents.jsx StatsTab). */
export const s = {
  wrap: { display: "flex", flexDirection: "column", maxWidth: 1000 } satisfies CSSProperties,
  cards: { display: "flex", gap: 12, marginBottom: 20 } satisfies CSSProperties,
  grid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 16,
    marginBottom: 16,
  } satisfies CSSProperties,
  muted: { fontSize: 12.5, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 16, maxWidth: 1000 } satisfies CSSProperties,
  skeletonCards: { display: "flex", gap: 12 } satisfies CSSProperties,

  /* Findings by severity */
  figure: { margin: 0 } satisfies CSSProperties,
  bars: {
    display: "flex",
    alignItems: "flex-end",
    gap: 12,
    height: 120,
    padding: "0 4px",
    margin: 0,
  } satisfies CSSProperties,
  barCol: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    gap: 2,
    height: "100%",
  } satisfies CSSProperties,
  barSeg: (heightPct: number, color: string): CSSProperties => ({
    height: `${heightPct}%`,
    background: color,
    borderRadius: 2,
  }),
  barLabel: {
    fontSize: 10.5,
    color: "var(--text-muted)",
    textAlign: "center",
    marginTop: 4,
  } satisfies CSSProperties,
  legend: { display: "flex", gap: 14, marginTop: 12, fontSize: 11.5 } satisfies CSSProperties,
  legendItem: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({ width: 9, height: 9, borderRadius: 2, background: color }),
  donutWrap: { display: "grid", placeItems: "center", paddingTop: 6 } satisfies CSSProperties,

  /* Run history */
  tableWrap: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "9px 14px",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  td,
  stampTd: { ...td, color: "var(--text-secondary)", fontSize: 11.5 } satisfies CSSProperties,
  prTd: { ...td, color: "var(--accent-text)" } satisfies CSSProperties,
  traceLink: {
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textUnderlineOffset: 2,
  } satisfies CSSProperties,
  traceNone: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
