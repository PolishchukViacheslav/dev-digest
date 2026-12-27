import type { CSSProperties } from "react";

/* The outcome line hangs under the button (absolute), so a long result never widens the toolbar:
   the caption and the page title stay where they are. A line that does not fit is cut with an
   ellipsis; the full text is the element's title. It fits in the 16 px gap the toolbar leaves. */
const line = {
  position: "absolute",
  top: "calc(100% + 2px)",
  right: 0,
  maxWidth: 460,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: 12,
  lineHeight: "14px",
} satisfies CSSProperties;

export const s = {
  root: { position: "relative", display: "inline-flex", alignItems: "center" } satisfies CSSProperties,
  outcome: { ...line, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { ...line, color: "var(--crit)" } satisfies CSSProperties,
} as const;
