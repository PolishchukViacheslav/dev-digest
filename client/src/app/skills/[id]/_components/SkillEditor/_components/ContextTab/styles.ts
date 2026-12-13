import type { CSSProperties } from "react";

/** Co-located styles for the skill Context tab. */
export const s = {
  loading: { display: "flex", flexDirection: "column", gap: 10, maxWidth: 760 } satisfies CSSProperties,
  box: {
    margin: "16px 0 0",
    padding: "12px 14px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    maxWidth: 760,
  } satisfies CSSProperties,
  caption: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: "var(--text-muted)",
    marginBottom: 8,
  } satisfies CSSProperties,
  code: {
    margin: 0,
    fontFamily: "var(--font-mono, monospace)",
    fontSize: 12,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
