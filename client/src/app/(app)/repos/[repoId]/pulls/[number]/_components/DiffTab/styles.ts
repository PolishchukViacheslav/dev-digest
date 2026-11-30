import type { CSSProperties } from "react";
import type { SmartDiffRole } from "@devdigest/shared";
import { ROLE_COLOR } from "./constants";

export const s = {
  toolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    margin: "4px 0 12px",
  } satisfies CSSProperties,
  summary: { fontSize: 13 } satisfies CSSProperties,
  additions: { color: "var(--code-add-text)" } satisfies CSSProperties,
  deletions: { color: "var(--code-del-text)" } satisfies CSSProperties,
  /** Smart / original order switch: a <fieldset> drawn as a segmented control. */
  orderToggle: {
    display: "inline-flex",
    gap: 2,
    margin: 0,
    minWidth: 0,
    padding: 2,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  orderBtn: (pressed: boolean): CSSProperties => ({
    padding: "4px 12px",
    fontSize: 12,
    borderRadius: 6,
    border: 0,
    cursor: "pointer",
    background: pressed ? "var(--bg-elevated)" : "transparent",
    color: pressed ? "var(--text-primary)" : "var(--text-muted)",
    fontWeight: pressed ? 600 : 400,
  }),
  groups: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Sticky group header; an empty group can't be opened. */
  groupHeader: (hasFiles: boolean): CSSProperties => ({
    position: "sticky",
    top: 0,
    zIndex: 3,
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 12px",
    background: "var(--bg-primary)",
    border: 0,
    borderBottom: "1px solid var(--border)",
    color: "var(--text-primary)",
    cursor: hasFiles ? "pointer" : "default",
    textAlign: "left",
  }),
  groupChevron: (open: boolean): CSSProperties => ({
    transform: open ? "rotate(90deg)" : undefined,
    transition: "transform .15s",
  }),
  roleSwatch: (role: SmartDiffRole): CSSProperties => ({
    width: 9,
    height: 9,
    borderRadius: 2,
    background: ROLE_COLOR[role],
  }),
  groupLabel: { fontWeight: 600, fontSize: 14 } satisfies CSSProperties,
  groupDesc: { fontSize: 12, color: "var(--text-muted)", flex: 1 } satisfies CSSProperties,
  groupFindings: { fontSize: 12, color: "var(--crit)", fontWeight: 600 } satisfies CSSProperties,
  groupCount: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  groupBody: { paddingTop: 8 } satisfies CSSProperties,
} as const;
