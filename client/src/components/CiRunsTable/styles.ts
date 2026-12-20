import type { CSSProperties } from "react";
import type { CiRunStatus } from "@devdigest/shared";

export const s = {
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 13,
  } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "8px 12px",
    fontSize: 11,
    fontWeight: 600,
    color: "var(--text-muted)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  td: {
    padding: "10px 12px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  prColumn: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
  } satisfies CSSProperties,
  prNumber: {
    fontWeight: 600,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  prTitle: {
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  findingsGroup: {
    display: "flex",
    gap: 4,
  } satisfies CSSProperties,
  statusBadge: (status: CiRunStatus): CSSProperties => ({
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
    backgroundColor:
      status === "succeeded"
        ? "var(--ok-bg)"
        : status === "no_findings"
          ? "var(--info-bg)"
          : "var(--crit-bg)",
    color: status === "succeeded" ? "var(--ok)" : status === "no_findings" ? "var(--info)" : "var(--crit)",
  }),
  actions: {
    textAlign: "right",
    padding: "10px 12px",
    borderBottom: "1px solid var(--border)",
    fontSize: 12,
  } satisfies CSSProperties,
  actionLink: {
    color: "var(--accent)",
    textDecoration: "none",
  } satisfies CSSProperties,
} as const;
