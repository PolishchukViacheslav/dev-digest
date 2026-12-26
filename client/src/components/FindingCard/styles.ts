import type { CSSProperties } from "react";

/** Co-located styles for FindingCard (extracted from inline styles). */
export const s = {
  card: (focused: boolean, sevColor: string, muted: boolean): CSSProperties => ({
    borderRadius: 8,
    // Per-side longhands for widths and colours. `borderColor` is a shorthand: when
    // `focused` flipped, React rewrote it, which also reset the left side, and the
    // severity stripe turned grey. (`borderStyle` never changes, so it can stay.)
    borderStyle: "solid",
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderLeftWidth: 3,
    borderTopColor: focused ? sevColor : "var(--border)",
    borderRightColor: focused ? sevColor : "var(--border)",
    borderBottomColor: focused ? sevColor : "var(--border)",
    borderLeftColor: sevColor,
    background: "var(--bg-elevated)",
    overflow: "hidden",
    opacity: muted ? 0.6 : 1,
    transition: "opacity .2s, border-color .12s, box-shadow .12s",
    boxShadow: focused ? `0 0 0 1px ${sevColor}` : "none",
  }),
  /** The title button covers the header from here (position: relative). */
  header: {
    position: "relative",
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    padding: "14px 16px",
  } satisfies CSSProperties,
  /** The expand/collapse button around the title: looks like plain text. */
  toggle: {
    padding: 0,
    border: "none",
    background: "none",
    color: "inherit",
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  /** Controls above the stretched title button (its overlay has z-index 1). */
  raised: { position: "relative", zIndex: 2 } satisfies CSSProperties,
  /** file:line without a GitHub link (repo or head sha unknown), styled like MonoLink. */
  location: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  badgeWrap: { paddingTop: 1 } satisfies CSSProperties,
  headerMain: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  titleRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  title: (muted: boolean, dismissed: boolean): CSSProperties => ({
    fontSize: 14,
    fontWeight: 600,
    color: muted ? "var(--text-muted)" : "var(--text-primary)",
    textDecoration: dismissed ? "line-through" : "none",
  }),
  acceptedTag: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12,
    fontWeight: 600,
    color: "var(--ok)",
  } satisfies CSSProperties,
  dismissedTag: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  metaRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginTop: 5,
  } satisfies CSSProperties,
  chevron: (expanded: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: expanded ? "rotate(180deg)" : "none",
    transition: "transform .15s",
    marginTop: 2,
    flexShrink: 0,
  }),
  body: { padding: "14px 16px 16px", borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  trifectaWrap: { marginBottom: 14 } satisfies CSSProperties,
  prose: {
    fontSize: 14,
    lineHeight: 1.6,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  suggestionWrap: { marginTop: 14 } satisfies CSSProperties,
  suggestionLabel: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.05em",
    color: "var(--text-muted)",
    marginBottom: 8,
    textTransform: "uppercase",
  } satisfies CSSProperties,
  actions: {
    display: "flex",
    gap: 8,
    marginTop: 14,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  composer: {
    marginTop: 12,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  composerActions: { display: "flex", gap: 8 } satisfies CSSProperties,
} as const;

/** Styles of the Learn dialog and the reply form. */
export const learnStyles = {
  body: { padding: "20px 24px 4px" } satisfies CSSProperties,
  row: { display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: 12 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.45 } satisfies CSSProperties,
  wide: {
    padding: "10px 12px",
    marginBottom: 16,
    borderRadius: 7,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", marginBottom: 16 } satisfies CSSProperties,
  result: {
    fontSize: 14,
    color: "var(--text-secondary)",
    lineHeight: 1.5,
    padding: "4px 0 20px",
  } satisfies CSSProperties,
  resultLink: { color: "var(--accent)", fontWeight: 600 } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
  centered: { padding: 24, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
  replyError: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
