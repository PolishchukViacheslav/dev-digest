import type { CSSProperties } from "react";

export const s = {
  action: { marginTop: 16 } satisfies CSSProperties,
  // Looks like the kit's secondary Button; it is a link because it navigates.
  backLink: {
    display: "inline-flex",
    alignItems: "center",
    padding: "7px 13px",
    fontSize: 13,
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    textDecoration: "none",
  } satisfies CSSProperties,
} as const;
