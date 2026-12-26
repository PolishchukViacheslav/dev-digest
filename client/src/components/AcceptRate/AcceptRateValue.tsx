import { NO_VALUE } from "@/lib/format";
import { acceptColor, acceptRateOf, toPercent } from "@/lib/agentStats";
import { s } from "./styles";

type AcceptRateValueProps = {
  accepted: number;
  dismissed: number;
  /** Word after the percent, e.g. "accept" → "78% accept". */
  suffix?: string;
};

/** The accept rate alone: "78%" in green (≥ 60 %) or amber, or "—" when nothing was triaged.
 *  Always pair it with AcceptRateDenominator (CI-AC26); AcceptRate does both. */
export function AcceptRateValue({ accepted, dismissed, suffix }: AcceptRateValueProps) {
  const rate = acceptRateOf(accepted, dismissed);
  if (rate === null) return <span style={s.none}>{NO_VALUE}</span>;
  return (
    <span className="tnum" style={s.value(acceptColor(rate))}>
      {toPercent(rate)}%{suffix ? ` ${suffix}` : null}
    </span>
  );
}
