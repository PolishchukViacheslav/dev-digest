import { useTranslations } from "next-intl";
import { s } from "./styles";

type AcceptRateDenominatorProps = {
  accepted: number;
  dismissed: number;
  /** Findings nobody accepted or dismissed in the studio (CI findings are never triaged). */
  untriaged: number;
};

/** What an accept rate is made of (CI-AC26, Q5): "39/50 triaged in studio · 12 untriaged",
 *  or "no triaged findings · 12 untriaged" when the denominator is 0. */
export function AcceptRateDenominator({ accepted, dismissed, untriaged }: AcceptRateDenominatorProps) {
  const t = useTranslations("agentPerformance.acceptRate");
  const triaged = accepted + dismissed;
  const base = triaged === 0 ? t("none") : t("denominator", { accepted, triaged });
  return (
    <span className="tnum" style={s.denominator}>
      {base} · {t("untriaged", { count: untriaged })}
    </span>
  );
}
