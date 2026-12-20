import type { CSSProperties } from "react";

export const s = {
  skeleton: { padding: "28px", display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  skeletonRow: { display: "flex", gap: 12 } satisfies CSSProperties,
} as const;
