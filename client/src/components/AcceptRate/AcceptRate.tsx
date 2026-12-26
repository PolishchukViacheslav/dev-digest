import type React from "react";
import { AcceptRateDenominator } from "./AcceptRateDenominator";
import { AcceptRateValue } from "./AcceptRateValue";
import { s } from "./styles";

type AcceptRateProps = {
  accepted: number;
  dismissed: number;
  untriaged: number;
  /** `inline`: "78% · 39/50 triaged in studio · 12 untriaged" on one line; `stacked`: the
   *  denominator on a second line (table cells). */
  layout?: "inline" | "stacked";
  /** Word after the percent ("accept"). */
  suffix?: string;
  /** Shown right after the rate, e.g. a trend arrow. */
  trailing?: React.ReactNode;
};

/** An agent's accept rate, accepted ÷ (accepted + dismissed) over findings triaged in the studio,
 *  always with its denominator and the untriaged count (CI-AC26). Every screen shows it through this. */
export function AcceptRate({
  accepted,
  dismissed,
  untriaged,
  layout = "inline",
  suffix,
  trailing,
}: AcceptRateProps) {
  const value = (
    <span style={s.valueRow}>
      <AcceptRateValue accepted={accepted} dismissed={dismissed} suffix={suffix} />
      {trailing}
    </span>
  );
  const denominator = (
    <AcceptRateDenominator accepted={accepted} dismissed={dismissed} untriaged={untriaged} />
  );
  if (layout === "stacked") {
    return (
      <span style={s.stacked}>
        {value}
        {denominator}
      </span>
    );
  }
  return (
    <span style={s.inline}>
      {value}
      <span aria-hidden="true" style={s.separator}>
        ·
      </span>
      {denominator}
    </span>
  );
}
