import type { CSSProperties } from "react";

export const s = {
  wrap: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
    textAlign: "center",
    background: "var(--bg-primary)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  title: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  body: {
    fontSize: 14,
    color: "var(--text-secondary)",
    maxWidth: 420,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  retry: {
    marginTop: 8,
    padding: "7px 13px",
    fontSize: 13,
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    cursor: "pointer",
  } satisfies CSSProperties,
} as const;
