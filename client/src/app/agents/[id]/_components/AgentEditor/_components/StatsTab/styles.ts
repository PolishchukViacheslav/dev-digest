import type { CSSProperties } from "react";

const td: CSSProperties = {
  padding: "10px 14px",
  borderBottom: "1px solid var(--border)",
  verticalAlign: "middle",
};

/** Styles of the agent editor Stats tab (design §9, screen_agents.jsx StatsTab). */
export const s = {
  wrap: { display: "flex", flexDirection: "column", maxWidth: 1000 } satisfies CSSProperties,
  /* grid columns come from .dd-kpi-row (globals.css): four in a row, two by two in a narrow panel */
  cards: { gap: 12, marginBottom: 20 } satisfies CSSProperties,
  grid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 16,
    marginBottom: 16,
  } satisfies CSSProperties,
  caption: { fontSize: 12, color: "var(--text-muted)", margin: "0 0 8px" } satisfies CSSProperties,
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
  barStack: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    gap: 2,
  } satisfies CSSProperties,
  barUpcoming: {
    height: 4,
    borderRadius: 2,
    border: "1px dashed var(--border-strong)",
  } satisfies CSSProperties,
  barState: {
    fontSize: 10,
    color: "var(--text-muted)",
    textAlign: "center",
    minHeight: 12,
    whiteSpace: "nowrap",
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
  donutWrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
    paddingTop: 6,
  } satisfies CSSProperties,
  donutCentre: { fontSize: 22, fontWeight: 700 } satisfies CSSProperties,
  smallSample: {
    fontSize: 10.5,
    fontWeight: 600,
    lineHeight: 1.4,
    padding: "0 6px",
    borderRadius: 999,
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
    background: "var(--bg-hover)",
  } satisfies CSSProperties,
  toolbar: { maxWidth: 1000, marginBottom: 16 } satisfies CSSProperties,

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
} as const;
