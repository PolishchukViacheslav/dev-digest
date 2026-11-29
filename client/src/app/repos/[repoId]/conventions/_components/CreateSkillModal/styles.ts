import type { CSSProperties } from "react";

export const s = {
  body: { display: "flex", flexDirection: "column", gap: 14 },
  selection: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: 180,
    overflowY: "auto",
    padding: "8px 10px",
    border: "1px solid var(--border)",
    borderRadius: 8,
  },
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 },
} satisfies Record<string, CSSProperties>;
