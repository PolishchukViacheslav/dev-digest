import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { toPercent } from "@/lib/agentStats";
import { acceptTrend } from "./helpers";
import { s } from "./styles";

/** Accept-rate direction against the previous period: green up, red down, read out with the old rate.
 *  The caller decides whether both periods are trustworthy enough to show it (E13). */
export function TrendArrow({ rate, prev }: { rate: number | null; prev: number | null }) {
  const t = useTranslations("agentPerformance.trend");
  const diff = acceptTrend(rate, prev);
  if (diff === null || prev === null) return null;
  if (diff === 0) return <span className="dd-sr-only">{t("flat")}</span>;
  const up = diff > 0;
  const Arrow = up ? Icon.ArrowUp : Icon.ArrowDown;
  return (
    <span style={s.trend(up ? "var(--ok)" : "var(--crit)")}>
      <Arrow aria-hidden="true" size={12} />
      <span className="dd-sr-only">{t(up ? "up" : "down", { prev: toPercent(prev) })}</span>
    </span>
  );
}
