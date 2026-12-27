import { useTranslations } from "next-intl";
import { s } from "./styles";

type AcceptRateBasedOnProps = {
  /** Findings accepted or dismissed in the studio. */
  decided: number;
  /** Studio findings nobody decided yet; shown on hover and read out, not counted in the rate. */
  undecided: number;
};

/** "based on <N> studio findings" under an accept rate; the undecided count is in the `title` and in
 *  screen-reader text (E8). */
export function AcceptRateBasedOn({ decided, undecided }: AcceptRateBasedOnProps) {
  const t = useTranslations("agentPerformance.acceptRate");
  const undecidedText = t("undecided", { count: undecided });
  return (
    <span className="tnum" style={s.basedOn} title={undecidedText}>
      {t("basedOn", { count: decided })}
      <span className="dd-sr-only"> · {undecidedText}</span>
    </span>
  );
}
