import type { CSSProperties } from "react";

/** Co-located styles for SkillDetailView (same split layout as the Agent Editor). */
export const s = {
  layout: { display: "flex", height: "calc(100vh - 52px)" } satisfies CSSProperties,
  sidebar: {
    width: 300,
    flexShrink: 0,
    borderRight: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  sidebarHead: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "16px 16px 14px",
  } satisfies CSSProperties,
  sidebarTitle: { fontSize: 18, fontWeight: 700, flex: 1 } satisfies CSSProperties,
  sidebarList: {
    flex: 1,
    overflow: "auto",
    listStyle: "none",
    margin: 0,
    padding: "0 12px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  loading: {
    flex: 1,
    padding: 28,
    display: "flex",
    flexDirection: "column",
    gap: 16,
  } satisfies CSSProperties,
  editorCol: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    minHeight: 0,
  } satisfies CSSProperties,
  editorHead: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "16px 24px 0 28px",
    flexShrink: 0,
  } satisfies CSSProperties,
  headIcon: { color: "var(--accent)", flexShrink: 0 } satisfies CSSProperties,
  h1: {
    fontSize: 18,
    fontWeight: 700,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  headActions: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 } satisfies CSSProperties,
  headError: { fontSize: 12, color: "var(--crit)", maxWidth: 320 } satisfies CSSProperties,
  editorBody: { flex: 1, minHeight: 0, overflow: "auto" } satisfies CSSProperties,
} as const;
