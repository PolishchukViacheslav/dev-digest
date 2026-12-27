import { useTranslations } from "next-intl";
import { AcceptRate } from "@/components/AcceptRate/AcceptRate";
import { formatUsd } from "@/lib/agentStats";
import { useGetAgentPerformanceRow } from "@/lib/hooks/useGetAgentPerformanceRow";
import { s } from "./styles";

/** "<n> runs · <x>% (<accepted>/<decided>) · $<avg> avg" over the last 30 days, with the shared
 *  accept-rate display (APD-AC12). Nothing while loading, on error, or when the agent has no runs. */
export function AgentCardStats({ agentId }: { agentId: string }) {
  const t = useTranslations("agentPerformance");
  const { data: row } = useGetAgentPerformanceRow(agentId);
  if (!row || row.runs === 0) return null;
  return (
    <div style={s.stats}>
      <div className="tnum">
        {t("agentCard.runs", { count: row.runs })} ·{" "}
        <AcceptRate accepted={row.accepted} dismissed={row.dismissed} /> ·{" "}
        {t("agentCard.avgCost", { cost: formatUsd(row.avg_cost_usd) })}
      </div>
    </div>
  );
}
