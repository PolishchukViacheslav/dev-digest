import type { CSSProperties } from "react";

const card: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 10,
  background: "var(--bg-elevated)",
  padding: "16px 18px",
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

export const s = {
  card,
  accepted: { ...card, borderColor: "var(--ok)" },
  rejected: { ...card, opacity: 0.6 },
  top: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 },
  rule: { margin: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.45, color: "var(--text-primary)" },
  tags: { display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" },
  buttons: { display: "flex", gap: 8, flexShrink: 0 },
  evidence: { border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" },
  evidenceHead: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border)",
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textDecoration: "none",
  },
  snippet: {
    margin: 0,
    padding: "10px 12px",
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    lineHeight: 1.55,
    whiteSpace: "pre",
    overflowX: "auto",
    color: "var(--text-primary)",
  },
  confidence: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 12.5,
    color: "var(--text-tertiary)",
  },
  bar: { width: 160 },
  edit: { display: "flex", flexDirection: "column", gap: 8 },
  editActions: { display: "flex", gap: 8 },
  main: { flex: 1, minWidth: 0 },
} satisfies Record<string, CSSProperties>;
