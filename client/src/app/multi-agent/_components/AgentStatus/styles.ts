import type { CSSProperties } from "react";

export const s = {
  root: (color: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 12,
    fontWeight: 600,
    color,
  }),
  spin: { animation: "ddspin 1s linear infinite" } satisfies CSSProperties,
} as const;
