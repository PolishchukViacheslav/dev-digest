/* Row — a labelled row in the trace's Configuration section. */
import type React from "react";
import { s } from "../styles";

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={s.row}>
      <span style={s.rowLabel}>{label}</span>
      {children}
    </div>
  );
}
