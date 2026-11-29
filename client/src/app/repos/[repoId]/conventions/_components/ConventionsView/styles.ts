import type { CSSProperties } from "react";

export const s = {
  page: {
    maxWidth: 1040,
    margin: "0 auto",
    padding: "28px 32px 64px",
    display: "flex",
    flexDirection: "column",
    gap: 18,
  },
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
  },
  title: { fontSize: 24, fontWeight: 600, margin: 0, color: "var(--text-primary)" },
  repoName: { fontFamily: "var(--font-mono)" },
  subtitle: { margin: "6px 0 0", color: "var(--text-secondary)", fontSize: 13.5 },
  actions: { display: "flex", alignItems: "center", gap: 10 },
  counter: { color: "var(--text-tertiary)", fontSize: 13 },
  hint: { color: "var(--text-tertiary)", fontSize: 12.5, margin: 0 },
  error: {
    border: "1px solid var(--critical, #e5484d)",
    borderRadius: 8,
    padding: "10px 14px",
    color: "var(--critical, #e5484d)",
    fontSize: 13,
  },
  list: { display: "flex", flexDirection: "column", gap: 14, listStyle: "none", margin: 0, padding: 0 },
} satisfies Record<string, CSSProperties>;
