import type { CSSProperties } from "react";

/** Co-located styles for RunStatus (extracted from inline styles). */
export const s = {
  wrap: { marginBottom: 10 } satisfies CSSProperties,
  multiRunLink: {
    display: "inline-block",
    marginBottom: 8,
    fontSize: 12.5,
    fontWeight: 500,
    color: "var(--accent-text)",
    textDecoration: "underline",
    textUnderlineOffset: 3,
  } satisfies CSSProperties,
} as const;
