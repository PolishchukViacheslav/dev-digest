import type { CSSProperties } from "react";

/** Styles for the severity "icon + count" groups (PR-list FINDINGS cell, timeline run row). */
export const s = {
  /** One "icon + count" group, dotted-underlined in its severity colour (signals "hover me"). */
  count: (color: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12.5,
    fontWeight: 600,
    color,
    borderBottom: `1px dotted ${color}`,
    paddingBottom: 1,
  }),
} as const;
