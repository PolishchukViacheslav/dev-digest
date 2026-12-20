import type { CSSProperties } from "react";

/** Co-located styles for AgentCard (extracted from inline styles). */
export const s = {
  card: (active: boolean, enabled: boolean): CSSProperties => ({
    // The name link (.dd-stretch) covers the card from here.
    position: "relative",
    padding: 14,
    borderRadius: 8,
    border: "1px solid " + (active ? "var(--border-strong)" : "var(--border)"),
    background: active ? "var(--bg-hover)" : "var(--bg-elevated)",
    opacity: enabled ? 1 : 0.6,
    marginBottom: 10,
  }),
  headerRow: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  iconBox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    background: "var(--accent-bg)",
    color: "var(--accent)",
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
  } satisfies CSSProperties,
  name: {
    fontSize: 14,
    fontWeight: 600,
    // The stretched link's focus ring (its ::after) inherits this, matching the card's corners.
    borderRadius: 8,
    flex: 1,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  /** Controls above the stretched name link (its overlay has z-index 1). */
  raised: { position: "relative", zIndex: 2, display: "inline-flex" } satisfies CSSProperties,
  deleteBtn: (pending: boolean): CSSProperties => ({
    position: "relative",
    zIndex: 2,
    background: "none",
    border: "none",
    cursor: pending ? "not-allowed" : "pointer",
    color: "var(--text-muted)",
    display: "inline-flex",
    padding: 4,
  }),
  description: {
    fontSize: 13,
    color: "var(--text-muted)",
    margin: "8px 0",
    lineHeight: 1.4,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  metaRow: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  stats: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    marginTop: 10,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  modelChip: (color: string): CSSProperties => ({
    fontSize: 12,
    fontWeight: 600,
    color,
    background: color + "1a",
    padding: "1px 8px",
    borderRadius: 4,
  }),
} as const;
