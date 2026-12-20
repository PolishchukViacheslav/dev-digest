import type { CSSProperties } from "react";

export const s = {
  wrap: {
    display: "flex",
    flexDirection: "column",
    gap: 24,
  } satisfies CSSProperties,
  header: {
    marginBottom: 12,
  } satisfies CSSProperties,
  h2: {
    fontSize: 16,
    fontWeight: 700,
    color: "var(--text-primary)",
    margin: 0,
  } satisfies CSSProperties,
  subtitle: {
    fontSize: 13,
    color: "var(--text-secondary)",
    margin: "6px 0 0",
  } satisfies CSSProperties,
  h3: {
    fontSize: 14,
    fontWeight: 600,
    color: "var(--text-primary)",
    margin: "0 0 12px",
  } satisfies CSSProperties,
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  emptyAction: {
    display: "flex",
    justifyContent: "center",
  } satisfies CSSProperties,
  addButton: {
    padding: "8px 16px",
    fontSize: 14,
    fontWeight: 600,
    backgroundColor: "var(--accent)",
    color: "white",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  } satisfies CSSProperties,
} as const;
