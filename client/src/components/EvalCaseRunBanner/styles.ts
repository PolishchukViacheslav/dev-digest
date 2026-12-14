import type { CSSProperties } from "react";

export const s = {
  banner: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 13,
    lineHeight: 1.45,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  icon: { flexShrink: 0, marginTop: 1 } satisfies CSSProperties,
  spin: { flexShrink: 0, marginTop: 1, animation: "ddspin 1s linear infinite" } satisfies CSSProperties,
  text: { minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  strong: { color: "var(--text-primary)", fontWeight: 600 } satisfies CSSProperties,
} as const;
