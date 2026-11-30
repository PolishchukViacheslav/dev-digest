import type { CSSProperties } from "react";

/** Co-located styles for the skill StatsTab. */
export const s = {
  wrap: { maxWidth: 680, display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  tiles: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: 12,
    margin: 0,
  } satisfies CSSProperties,
  tile: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: "14px 16px",
    display: "flex",
    flexDirection: "column-reverse",
    gap: 4,
  } satisfies CSSProperties,
  tileValue: {
    margin: 0,
    fontSize: 26,
    fontWeight: 700,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  tileLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  agentLink: { fontSize: 14, color: "var(--accent-text)" } satisfies CSSProperties,
  barRow: {
    display: "grid",
    gridTemplateColumns: "140px 1fr 40px",
    alignItems: "center",
    gap: 12,
  } satisfies CSSProperties,
  barLabel: {
    fontSize: 13,
    color: "var(--text-secondary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  barTrack: {
    height: 8,
    borderRadius: 4,
    background: "var(--bg-hover)",
    overflow: "hidden",
  } satisfies CSSProperties,
  /** One bar, as wide as its share of the largest count. */
  bar: (sharePct: number): CSSProperties => ({
    display: "block",
    width: `${sharePct}%`,
    height: "100%",
    borderRadius: 4,
    background: "var(--accent)",
  }),
  barCount: { fontSize: 13, color: "var(--text-muted)", textAlign: "right" } satisfies CSSProperties,
} as const;
