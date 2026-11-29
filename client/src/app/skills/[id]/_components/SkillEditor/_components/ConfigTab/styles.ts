import type { CSSProperties } from "react";

/** Co-located styles for the skill ConfigTab (same frame as the agent ConfigTab). */
export const s = {
  wrap: { maxWidth: 760 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", marginBottom: 6 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  enabledLabel: {
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  enabledHint: { fontSize: 12, color: "var(--text-muted)", marginBottom: 20 } satisfies CSSProperties,
  error: { color: "var(--crit)" } satisfies CSSProperties,
  bodyMeta: { display: "flex", alignItems: "center", gap: 10, fontSize: 12 } satisfies CSSProperties,
  unsaved: { color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  tokens: { color: "var(--text-muted)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, marginTop: 10 } satisfies CSSProperties,
  savedNote: { alignSelf: "center", fontSize: 13, color: "var(--ok)" } satisfies CSSProperties,
} as const;
