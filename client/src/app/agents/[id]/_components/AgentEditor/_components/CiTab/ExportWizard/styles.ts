import type { CSSProperties } from "react";

export const s = {
  modal: {
    maxWidth: 720,
  } satisfies CSSProperties,
  content: {
    display: "flex",
    flexDirection: "column",
    gap: 24,
    padding: "24px",
  } satisfies CSSProperties,
  step: {
    display: "flex",
    flexDirection: "column",
    gap: 24,
  } satisfies CSSProperties,
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  label: {
    fontSize: 14,
    fontWeight: 600,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  targetsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: 12,
  } satisfies CSSProperties,
  targetCard: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: 12,
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    cursor: "pointer",
    textAlign: "left",
    transition: "all 0.2s",
  } satisfies CSSProperties,
  targetCardActive: {
    borderColor: "var(--accent)",
    backgroundColor: "var(--accent-bg)",
  } satisfies CSSProperties,
  targetLabel: {
    fontSize: 14,
    fontWeight: 600,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  targetDesc: {
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  recommended: {
    marginLeft: 8,
    fontSize: 10,
    fontWeight: 600,
    color: "var(--ok)",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  actions: {
    display: "flex",
    gap: 12,
    justifyContent: "flex-end",
  } satisfies CSSProperties,
} as const;
