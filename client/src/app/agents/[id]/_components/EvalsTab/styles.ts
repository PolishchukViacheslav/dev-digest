import type { CSSProperties } from "react";

/** Co-located styles for the Agent Editor Evals tab (metric tiles above the shared cases panel). */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 24, maxWidth: 960 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  subtitle: { margin: "2px 0 0", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  link: { fontSize: 13, color: "var(--accent)" } satisfies CSSProperties,
  muted: { fontSize: 12, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
} as const;
