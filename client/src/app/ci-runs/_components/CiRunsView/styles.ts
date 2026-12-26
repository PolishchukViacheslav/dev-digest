import type { CSSProperties } from "react";

export const s = {
  page: {
    display: "flex",
    flexDirection: "column",
    paddingBottom: 40,
  } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "flex-end",
    gap: 12,
    padding: "20px 28px 6px",
  } satisfies CSSProperties,
  h1: {
    fontSize: 22,
    fontWeight: 700,
    letterSpacing: "-0.02em",
  } satisfies CSSProperties,
  subtitle: {
    fontSize: 13,
    color: "var(--text-secondary)",
    marginTop: 3,
  } satisfies CSSProperties,
  headerActions: {
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    gap: 10,
  } satisfies CSSProperties,
  autoRefresh: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 11.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    background: "var(--ok)",
  } satisfies CSSProperties,
  notice: {
    padding: "8px 28px 0",
  } satisfies CSSProperties,
  filters: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    padding: "12px 28px",
    margin: 0,
    border: 0,
    minWidth: 0,
  } satisfies CSSProperties,
  content: {
    margin: "6px 28px 0",
  } satisfies CSSProperties,
  chip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    padding: "5px 12px",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "var(--border)",
    background: "transparent",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  chipActive: {
    borderColor: "var(--accent)",
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
  } satisfies CSSProperties,
} as const;
