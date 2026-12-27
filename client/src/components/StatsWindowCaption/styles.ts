import type { CSSProperties } from "react";

export const s = {
  caption: { fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  since: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
