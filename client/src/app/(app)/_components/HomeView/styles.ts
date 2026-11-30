import type { CSSProperties } from "react";

/** Styles for the root screen (/), which redirects to the active repo. */
export const s = {
  loading: { display: "flex", flexDirection: "column", gap: 12, maxWidth: 480 } satisfies CSSProperties,
  redirecting: { color: "var(--text-secondary)", marginBottom: 14 } satisfies CSSProperties,
} as const;
