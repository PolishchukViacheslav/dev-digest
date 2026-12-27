import type { CSSProperties } from "react";

export const s = {
  root: { display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  outcome: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { fontSize: 12.5, color: "var(--crit)" } satisfies CSSProperties,
} as const;
