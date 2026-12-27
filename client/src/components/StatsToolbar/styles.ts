import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 14,
  } satisfies CSSProperties,
} as const;
