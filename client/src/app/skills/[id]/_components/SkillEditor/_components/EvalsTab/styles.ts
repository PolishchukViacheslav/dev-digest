import type { CSSProperties } from "react";

/** Co-located styles for the Skill Editor Evals tab (mockup 7). */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 20, maxWidth: 960 } satisfies CSSProperties,
  picker: { maxWidth: 420 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
} as const;
