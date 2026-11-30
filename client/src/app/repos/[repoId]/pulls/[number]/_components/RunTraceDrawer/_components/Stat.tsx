/* Stat — one labelled number tile in the trace's Stats section. */
import type React from "react";
import { s } from "../styles";

export function Stat({ label, val }: { label: string; val: React.ReactNode }) {
  return (
    <div style={s.stat}>
      <div style={s.statLabel}>{label}</div>
      <div className="tnum" style={s.statVal}>
        {val}
      </div>
    </div>
  );
}
