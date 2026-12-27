import type React from "react";
import { useTranslations } from "next-intl";
import { NO_VALUE } from "@/lib/format";
import { acceptColor, acceptRateOf, decidedOf, isSmallSample, toPercent } from "@/lib/agentStats";
import { s } from "./styles";

type AcceptRateProps = {
  accepted: number;
  dismissed: number;
  /** Shown right after the rate, e.g. a trend arrow. */
  trailing?: React.ReactNode;
  /** `large` is for a figure shown in a big font (a summary card): the percentage keeps the big size and
   *  the fraction follows it as smaller muted text. Both parts never break inside. */
  large?: boolean;
};

/** An accept rate as "<x>% (<accepted>/<decided>)", green from 60 % and amber below, "—" when nothing
 *  is decided, with a "small sample" note (text, not colour only) at 1-4 decided findings (APD-AC12).
 *  Every screen and the agent cards show the rate through this. */
export function AcceptRate({ accepted, dismissed, trailing, large = false }: AcceptRateProps) {
  const t = useTranslations("agentPerformance.acceptRate");
  const decided = decidedOf(accepted, dismissed);
  const rate = acceptRateOf(accepted, dismissed);
  return (
    <span style={s.row}>
      {rate === null ? (
        <span style={s.none}>{NO_VALUE}</span>
      ) : (
        <span className="tnum" style={s.value(acceptColor(rate))}>
          {large
            ? t("percent", { percent: toPercent(rate) })
            : t("value", { percent: toPercent(rate), accepted, decided })}
        </span>
      )}
      {large && rate !== null && (
        <span className="tnum" style={s.fraction}>
          {t("fraction", { accepted, decided })}
        </span>
      )}
      {isSmallSample(decided) && <span style={s.badge}>{t("smallSample")}</span>}
      {trailing}
    </span>
  );
}
