import { useTranslations } from "next-intl";
import type { AgentPerformance } from "@devdigest/shared";
import { Card, Donut, type DonutSegment, SectionLabel } from "@devdigest/ui";
import { formatUsd } from "@/lib/agentStats";
import { DONUT_SIZE } from "./constants";
import { agentCostSegments, modelCostSegments } from "./helpers";
import { s } from "./styles";

/** "Cost breakdown" by agent and by model over the period's known costs; unknown costs are counted
 *  in a note, never as $0 (CI-AC32). */
export function CostBreakdown({ data }: { data: AgentPerformance }) {
  const t = useTranslations("agentPerformance.cost");
  const byAgent = agentCostSegments(data, t("deletedAgent"));
  const byModel = modelCostSegments(data.cost_by_model, t("unknownModel"));

  return (
    <div>
      <SectionLabel icon="DollarSign">{t("title")}</SectionLabel>
      <div style={s.costGrid}>
        <CostCard title={t("byAgent")} segments={byAgent} emptyText={t("none")} />
        <CostCard title={t("byModel")} segments={byModel} emptyText={t("none")} />
      </div>
      {data.cost_unknown_runs > 0 && (
        <p style={s.note}>{t("unknownRuns", { count: data.cost_unknown_runs })}</p>
      )}
    </div>
  );
}

function CostCard({
  title,
  segments,
  emptyText,
}: {
  title: string;
  segments: DonutSegment[];
  emptyText: string;
}) {
  return (
    <Card>
      <div style={s.costTitle}>{title}</div>
      {segments.length === 0 ? (
        <p style={s.muted}>{emptyText}</p>
      ) : (
        <Donut segments={segments} size={DONUT_SIZE} formatValue={formatUsd} />
      )}
    </Card>
  );
}
