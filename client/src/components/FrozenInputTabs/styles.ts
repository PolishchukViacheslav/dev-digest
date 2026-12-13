import type { CSSProperties } from "react";

export const s = {
  pre: {
    margin: 0,
    padding: 12,
    maxHeight: 320,
    overflow: "auto",
    fontSize: 12,
    lineHeight: 1.5,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 7,
    whiteSpace: "pre",
  } satisfies CSSProperties,
  body: { paddingTop: 12 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, fontSize: 13 } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: "0 0 4px" } satisfies CSSProperties,
  text: { margin: "0 0 12px", fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
