import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 28px 56px", minWidth: 0 } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  } satisfies CSSProperties,
  titleBlock: {
    display: "flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 12,
    flex: 1,
    minWidth: 0,
  } satisfies CSSProperties,
  title: { fontSize: 20, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  controls: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  recent: { width: 260 } satisfies CSSProperties,
  segment: {
    display: "inline-flex",
    gap: 2,
    margin: 0,
    padding: 2,
    minWidth: 0,
    border: "1px solid var(--border-strong)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  meta: {
    margin: "12px 0 20px",
    fontSize: 13.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  metaTitle: {
    color: "var(--text-primary)",
    fontWeight: 600,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  cost: { textDecoration: "underline dotted", cursor: "help" } satisfies CSSProperties,
  centered: { padding: "56px 28px" } satisfies CSSProperties,
} as const;
