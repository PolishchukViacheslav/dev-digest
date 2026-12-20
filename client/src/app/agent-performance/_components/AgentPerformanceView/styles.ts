import type { CSSProperties } from "react";

/** Agent, runs, avg cost, avg duration, accept, last run, view (design §12, accept widened for its denominator). */
const COLUMNS = "minmax(0, 1fr) 80px 90px 90px 170px 90px 60px";

/** Styles of the Agent Performance page (design §12, screen_agentperf.jsx). */
export const s = {
  page: { padding: "20px 28px 40px", maxWidth: 1040, margin: "0 auto" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-end", gap: 12, marginBottom: 18 } satisfies CSSProperties,
  h1: { fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", margin: "3px 0 0" } satisfies CSSProperties,
  headerRight: { marginLeft: "auto" } satisfies CSSProperties,
  cards: { display: "flex", gap: 14, marginBottom: 22 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  skeletonCards: { display: "flex", gap: 14 } satisfies CSSProperties,
  muted: { fontSize: 12.5, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,

  /* Most-active agent card */
  agentLine: { display: "flex", alignItems: "center", gap: 8, marginTop: 4 } satisfies CSSProperties,
  agentName: { fontSize: 14, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  agentSub: { fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  tile: (color: string, bg: string): CSSProperties => ({
    width: 28,
    height: 28,
    borderRadius: 7,
    background: bg,
    color,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
  }),

  /* Comparability caveat */
  caveat: {
    display: "flex",
    gap: 10,
    padding: "12px 14px",
    marginBottom: 14,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  caveatIcon: { color: "var(--warn)", flexShrink: 0, marginTop: 1 } satisfies CSSProperties,
  caveatTitle: { margin: 0, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  caveatBody: { margin: "2px 0 6px" } satisfies CSSProperties,
  caveatList: { margin: 0, paddingLeft: 18 } satisfies CSSProperties,

  /* Table */
  table: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    overflow: "hidden",
    background: "var(--bg-elevated)",
    marginBottom: 24,
  } satisfies CSSProperties,
  headRow: {
    display: "grid",
    gridTemplateColumns: COLUMNS,
    gap: 12,
    padding: "10px 18px",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  row: { borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  rowGrid: (hover: boolean): CSSProperties => ({
    // The name button (.dd-stretch) covers the row from here.
    position: "relative",
    display: "grid",
    gridTemplateColumns: COLUMNS,
    gap: 12,
    padding: "12px 18px",
    alignItems: "center",
    background: hover ? "var(--bg-surface)" : "transparent",
  }),
  agentCell: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } satisfies CSSProperties,
  nameBtn: {
    background: "none",
    border: "none",
    padding: 0,
    font: "inherit",
    fontSize: 13.5,
    fontWeight: 600,
    color: "var(--text-primary)",
    cursor: "pointer",
    textAlign: "left",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  cell: { fontSize: 13 } satisfies CSSProperties,
  lastRun: { fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Above the stretched name button (its overlay has z-index 1). */
  viewLink: {
    position: "relative",
    zIndex: 2,
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textUnderlineOffset: 2,
  } satisfies CSSProperties,
  trend: (color: string): CSSProperties => ({ display: "inline-flex", color }),
  detail: {
    display: "flex",
    alignItems: "center",
    gap: 20,
    padding: "0 18px 14px 56px",
    fontSize: 11.5,
    color: "var(--text-muted)",
    animation: "ddpop .15s ease",
  } satisfies CSSProperties,
  figure: { margin: 0 } satisfies CSSProperties,

  /* Cost breakdown */
  costGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 } satisfies CSSProperties,
  costTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    marginBottom: 14,
  } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)", margin: "10px 0 0" } satisfies CSSProperties,
} as const;
