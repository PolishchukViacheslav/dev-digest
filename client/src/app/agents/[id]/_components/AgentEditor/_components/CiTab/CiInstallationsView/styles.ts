import type { CSSProperties } from "react";
import type { CiInstallationStatus } from "@devdigest/shared";

export const s = {
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  } satisfies CSSProperties,
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  } satisfies CSSProperties,
  deploymentLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  deploymentStatus: {
    fontSize: 14,
    fontWeight: 600,
    color: "var(--text-primary)",
    marginTop: 4,
  } satisfies CSSProperties,
  installationsList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } satisfies CSSProperties,
  installationCard: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: 12,
    border: "1px solid var(--border)",
    borderRadius: 8,
    backgroundColor: "var(--bg-surface)",
  } satisfies CSSProperties,
  installationInfo: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  } satisfies CSSProperties,
  repoName: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  installationMeta: {
    display: "flex",
    gap: 12,
    fontSize: 11,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  status: (status: CiInstallationStatus): CSSProperties => ({
    display: "inline-block",
    padding: "2px 6px",
    backgroundColor:
      status === "active" ? "var(--ok-bg)" : status === "pr_open" ? "var(--info-bg)" : "var(--sugg-bg)",
    color: status === "active" ? "var(--ok)" : status === "pr_open" ? "var(--info)" : "var(--sugg)",
    borderRadius: 3,
    fontSize: 10,
    fontWeight: 600,
  }),
  lastRun: {
    fontSize: 11,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
