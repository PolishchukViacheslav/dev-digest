import type { CSSProperties } from "react";

export const s = {
  wrap: {
    display: "flex",
    flexDirection: "column",
    gap: 24,
    padding: "24px 32px 44px",
    maxWidth: 1100,
    margin: "0 auto",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
  } satisfies CSSProperties,
  h1: {
    fontSize: 24,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    margin: 0,
  } satisfies CSSProperties,
  subtitle: {
    fontSize: 14,
    color: "var(--text-secondary)",
    marginTop: 4,
    margin: "4px 0 0",
  } satisfies CSSProperties,
  headerActions: {
    display: "flex",
    gap: 16,
    alignItems: "center",
  } satisfies CSSProperties,
  autoRefresh: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  dot: {
    display: "inline-block",
    width: 6,
    height: 6,
    borderRadius: "50%",
    backgroundColor: "var(--ok)",
  } satisfies CSSProperties,
  refreshBtn: {
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 600,
    backgroundColor: "var(--accent)",
    color: "white",
    border: "none",
    borderRadius: 4,
    cursor: "pointer",
  } satisfies CSSProperties,
} as const;
