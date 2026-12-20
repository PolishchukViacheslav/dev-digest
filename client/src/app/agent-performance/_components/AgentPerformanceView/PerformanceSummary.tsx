import { useTranslations } from "next-intl";
import type { AgentPerformance } from "@devdigest/shared";
import { AcceptRateDenominator } from "@/components/AcceptRate/AcceptRateDenominator";
import { AcceptRateValue } from "@/components/AcceptRate/AcceptRateValue";
import { StatCard } from "@/components/StatCard/StatCard";
import {
  acceptRateOf,
  costDelta,
  costDeltaColor,
  formatUsd,
  formatUsdDelta,
  toPercent,
} from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { AgentTile } from "./AgentTile";
import { pooledTriage } from "./helpers";
import { s } from "./styles";

/** TOTAL RUNS, TOTAL COST, AVG ACCEPT RATE and MOST-ACTIVE AGENT for the period (CI-AC30). */
export function PerformanceSummary({ data }: { data: AgentPerformance }) {
  const t = useTranslations("agentPerformance");
  const days = data.window_days;
  const daily = data.runs_by_day.map((p) => p.value);
  const delta = costDelta(data.cost_total_usd, data.cost_total_prev_usd);
  const pooled = pooledTriage(data.agents);
  const rate = acceptRateOf(pooled.accepted, pooled.dismissed);
  const most = data.most_active_agent;
  const mostRow = most ? data.agents.find((a) => a.agent_id === most.agent_id) : undefined;

  return (
    <div style={s.cards}>
      <StatCard
        label={t("summary.totalRuns", { days })}
        value={data.runs_total}
        spark={{ data: daily, description: t("summary.runsByDay", { days, values: daily.join(", ") }) }}
      />
      <StatCard
        label={t("summary.totalCost", { days })}
        value={formatUsd(data.cost_total_usd)}
        delta={
          delta === null
            ? null
            : {
                text: formatUsdDelta(delta),
                color: costDeltaColor(delta),
                description: t("summary.costDelta", { delta: formatUsdDelta(delta), days }),
              }
        }
      />
      <StatCard
        label={t("summary.avgAcceptRate")}
        value={rate === null ? NO_VALUE : toPercent(rate)}
        suffix={rate === null ? undefined : "%"}
        ring={rate === null ? null : toPercent(rate)}
      >
        <AcceptRateDenominator {...pooled} />
      </StatCard>
      <StatCard label={t("summary.mostActive")}>
        {most ? (
          <div style={s.agentLine}>
            <AgentTile agentId={most.agent_id} />
            <div>
              <div style={s.agentName}>{most.name}</div>
              <div style={s.agentSub}>
                {t("agentCard.runs", { count: most.runs })} ·{" "}
                <AcceptRateValue
                  accepted={mostRow?.accepted ?? 0}
                  dismissed={mostRow?.dismissed ?? 0}
                  suffix={t("acceptRate.accept")}
                />
              </div>
              {mostRow && (
                <AcceptRateDenominator
                  accepted={mostRow.accepted}
                  dismissed={mostRow.dismissed}
                  untriaged={mostRow.pending}
                />
              )}
            </div>
          </div>
        ) : (
          <span>{t("summary.noAgent")}</span>
        )}
      </StatCard>
    </div>
  );
}
