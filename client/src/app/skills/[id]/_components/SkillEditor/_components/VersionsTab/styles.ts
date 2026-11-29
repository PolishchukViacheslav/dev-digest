import type { CSSProperties } from "react";
import type { DiffLine } from "./helpers";

const DIFF_TONE = {
  add: { color: "var(--code-add-text)", background: "var(--code-add)" },
  del: { color: "var(--code-del-text)", background: "var(--code-del)" },
  same: { color: "var(--text-secondary)", background: "transparent" },
} satisfies Record<DiffLine["kind"], { color: string; background: string }>;

/** Co-located styles for the skill VersionsTab. */
export const s = {
  wrap: { maxWidth: 760 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-muted)", margin: "4px 0 20px" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } satisfies CSSProperties,
  row: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: "10px 14px",
  } satisfies CSSProperties,
  rowHead: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  version: { fontWeight: 700, fontSize: 13, minWidth: 32 } satisfies CSSProperties,
  message: {
    flex: 1,
    minWidth: 120,
    fontSize: 13,
    color: "var(--text-secondary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  noMessage: { fontStyle: "italic", color: "var(--text-muted)" } satisfies CSSProperties,
  date: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  diffFigure: { margin: "10px 0 0" } satisfies CSSProperties,
  diff: {
    margin: 0,
    padding: "6px 0",
    borderRadius: 6,
    background: "var(--code-bg)",
    border: "1px solid var(--border)",
    fontSize: 12,
    lineHeight: 1.6,
    maxHeight: 320,
    overflow: "auto",
  } satisfies CSSProperties,
  diffLine: (kind: DiffLine["kind"]): CSSProperties => ({
    ...DIFF_TONE[kind],
    padding: "0 10px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  }),
} as const;
