import { useTranslations } from "next-intl";
import type { AgentPerformance } from "@devdigest/shared";
import { Card, Donut, type DonutSegment, SectionLabel } from "@devdigest/ui";
import { CostProvenance } from "@/components/CostProvenance/CostProvenance";
import { RunsWithoutCost } from "@/components/CostProvenance/RunsWithoutCost";
import { formatUsd } from "@/lib/agentStats";
import { DONUT_SIZE } from "./constants";
import { agentCostSegments, modelCostSegments } from "./helpers";
import { s } from "./styles";

/** "Cost breakdown" by agent and by model over the window's known costs. Each donut shows the TOTAL
 *  COST figure in its centre; runs without a known cost are counted beside the title, never as $0
 *  (APD-AC9, APD-AC10, APD-AC22). */
export function CostBreakdown({ data }: { data: AgentPerformance }) {
  const t = useTranslations("agentPerformance.cost");
  const estimated = (label: string) => t("sliceEstimated", { label });
  const byAgent = agentCostSegments(data.cost_by_agent, {
    deleted: t("deletedAgent"),
    other: (agents) => t("otherAgents", { count: agents }),
    estimated,
  });
  const byModel = modelCostSegments(data.cost_by_model, { unknown: t("unknownModel"), estimated });
  const total = data.cost.total_usd;

  return (
    <section>
      <div style={s.costHeader}>
        <SectionLabel icon="DollarSign">{t("title")}</SectionLabel>
        <CostProvenance summary={data.cost} />
        <RunsWithoutCost count={data.cost.runs_without_cost} />
      </div>
      <div style={s.costGrid}>
        <CostCard title={t("byAgent")} segments={byAgent} total={total} />
        <CostCard title={t("byModel")} segments={byModel} total={total} />
      </div>
    </section>
  );
}

function CostCard({
  title,
  segments,
  total,
}: {
  title: string;
  segments: DonutSegment[];
  total: number | null;
}) {
  const t = useTranslations("agentPerformance.cost");
  return (
    <Card>
      <div style={s.costTitle}>{title}</div>
      {total === null || segments.length === 0 ? (
        <p style={s.muted}>{t("noCost")}</p>
      ) : (
        <Donut
          segments={segments}
          size={DONUT_SIZE}
          formatValue={formatUsd}
          center={
            <span className="mono tnum" style={s.donutTotal}>
              <span className="dd-sr-only">{t("centre")} </span>
              {formatUsd(total)}
            </span>
          }
        />
      )}
    </Card>
  );
}
