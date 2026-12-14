import type { CSSProperties } from "react";

export const s = {
  right: { display: "inline-flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
} as const;
