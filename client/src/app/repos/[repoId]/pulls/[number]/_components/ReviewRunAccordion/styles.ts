import type { CSSProperties } from "react";

/** Co-located styles for the ReviewRunAccordion header (summary toggle + actions). */
export const s = {
  /** The summary button covers the header from here (position: relative). */
  header: {
    position: "relative",
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "13px 16px",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  /** Expand/collapse button holding agent, verdict and counts: looks like the plain header. */
  toggle: {
    display: "inline-flex",
    alignItems: "center",
    gap: 12,
    padding: 0,
    border: "none",
    background: "none",
    color: "inherit",
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  /** Above the stretched toggle (its overlay has z-index 1). */
  multiRunLink: {
    position: "relative",
    zIndex: 2,
    fontSize: 12,
    fontWeight: 500,
    color: "var(--accent-text)",
    textDecoration: "underline",
    textUnderlineOffset: 3,
  } satisfies CSSProperties,
  mutedIcon: { color: "var(--text-muted)" } satisfies CSSProperties,
  agentName: { fontWeight: 600, fontSize: 14 } satisfies CSSProperties,
  counts: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  when: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Above the stretched summary button (its overlay has z-index 1). */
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
  spin: { animation: "ddspin 1s linear infinite" } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    transform: open ? "rotate(180deg)" : "none",
    transition: "transform .15s",
    color: "var(--text-muted)",
  }),
} as const;
