import { useFormatter, useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { Donut } from "@devdigest/ui";
import { CATEGORY_SMALL_SAMPLE, categorySegments, categoryTotal, percentOf } from "./helpers";
import { s } from "./styles";

const DONUT_SIZE = 120;

/** "Findings by category": a donut with the total in its centre, a legend of "count · share" and a
 *  "small sample" note under 5 findings (E20). */
export function FindingsByCategory({ rows }: { rows: AgentStats["findings_by_category"] }) {
  const t = useTranslations("agentPerformance.statsTab");
  const format = useFormatter();
  const total = categoryTotal(rows);
  if (total === 0) return <p style={s.muted}>{t("noFindings")}</p>;

  return (
    <div style={s.donutWrap}>
      <Donut
        segments={categorySegments(rows)}
        size={DONUT_SIZE}
        formatValue={(count) => t("categoryLegend", { count, percent: percentOf(count, total) })}
        center={
          <span className="tnum" style={s.donutCentre}>
            <span aria-hidden="true">{format.number(total)}</span>
            <span className="dd-sr-only">{t("categoryCentre", { count: total })}</span>
          </span>
        }
      />
      {total < CATEGORY_SMALL_SAMPLE && <span style={s.smallSample}>{t("smallSample")}</span>}
    </div>
  );
}
