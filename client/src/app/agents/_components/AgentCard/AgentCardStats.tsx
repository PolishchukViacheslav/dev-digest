import { useTranslations } from "next-intl";
import { AcceptRateDenominator } from "@/components/AcceptRate/AcceptRateDenominator";
import { AcceptRateValue } from "@/components/AcceptRate/AcceptRateValue";
import { formatUsd } from "@/lib/agentStats";
import { useGetAgentPerformanceRow } from "@/lib/hooks/useGetAgentPerformanceRow";
import { s } from "./styles";

/** "<n> runs · <x>% accept · $<avg> avg" over the last 30 days, with the accept-rate denominator
 *  (CI-AC35, CI-AC26). Nothing while loading, on error, or when the agent has no runs. */
export function AgentCardStats({ agentId }: { agentId: string }) {
  const t = useTranslations("agentPerformance");
  const { data: row } = useGetAgentPerformanceRow(agentId);
  if (!row || row.runs === 0) return null;
  return (
    <div style={s.stats}>
      <div className="tnum">
        {t("agentCard.runs", { count: row.runs })} ·{" "}
        <AcceptRateValue accepted={row.accepted} dismissed={row.dismissed} suffix={t("acceptRate.accept")} />{" "}
        · {t("agentCard.avgCost", { cost: formatUsd(row.avg_cost_usd) })}
      </div>
      <AcceptRateDenominator accepted={row.accepted} dismissed={row.dismissed} untriaged={row.pending} />
    </div>
  );
}
