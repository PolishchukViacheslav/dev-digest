import { useFormatter, useTranslations } from "next-intl";
import type { AgentPerformance } from "@devdigest/shared";
import { AcceptRate } from "@/components/AcceptRate/AcceptRate";
import { AcceptRateBasedOn } from "@/components/AcceptRate/AcceptRateBasedOn";
import { CostProvenance } from "@/components/CostProvenance/CostProvenance";
import { RunsWithoutCost } from "@/components/CostProvenance/RunsWithoutCost";
import { StatCard } from "@/components/StatCard/StatCard";
import { costDelta, costDeltaColor, decidedOf, formatUsd, formatUsdDelta, toPercent } from "@/lib/agentStats";
import { AgentTile } from "./AgentTile";
import { s } from "./styles";

/** TOTAL RUNS, TOTAL COST, AVG ACCEPT RATE and MOST-ACTIVE AGENT for the window (APD-AC7). The window
 *  is named by the caption above, so the card labels carry no suffix (E1). */
export function PerformanceSummary({ data }: { data: AgentPerformance }) {
  const t = useTranslations("agentPerformance");
  const format = useFormatter();
  const series = data.runs_series.map((p) => p.value);
  const delta = costDelta(data.cost.total_usd, data.cost_total_prev_usd);
  const { totals } = data;
  const most = data.most_active_agent;

  return (
    <div className="dd-kpi-frame">
      <div className="dd-kpi-row" style={s.cards}>
        <StatCard
          label={t("summary.totalRuns")}
          value={format.number(data.runs_total)}
          spark={{
            data: series,
            description: t("summary.runsSeries", {
              unit: data.window.series_unit,
              values: series.join(", "),
            }),
          }}
        />
        <StatCard
          label={t("summary.totalCost")}
          value={formatUsd(data.cost.total_usd)}
          delta={
            delta === null
              ? null
              : {
                  text: formatUsdDelta(delta),
                  color: costDeltaColor(delta),
                  description: t("summary.costDelta", {
                    delta: formatUsdDelta(delta),
                    days: data.window.days,
                  }),
                }
          }
          deltaUnavailable={
            delta === null && data.cost.total_usd !== null ? t("summary.noHistory") : undefined
          }
        >
          <CostProvenance summary={data.cost} />
          <RunsWithoutCost count={data.cost.runs_without_cost} />
        </StatCard>
        <StatCard
          label={t("summary.avgAcceptRate")}
          value={<AcceptRate large accepted={totals.accepted} dismissed={totals.dismissed} />}
          ring={totals.accept_rate === null ? null : toPercent(totals.accept_rate)}
        >
          <AcceptRateBasedOn decided={totals.decided} undecided={totals.undecided} />
        </StatCard>
        <StatCard label={t("summary.mostActive")}>
          {most ? (
            <div style={s.agentLine}>
              <AgentTile agentId={most.agent_id} />
              <div>
                <div style={s.agentName}>{most.name}</div>
                <div style={s.agentSub}>
                  {t("summary.mostActiveRuns", { count: most.runs })}
                  {decidedOf(most.accepted, most.dismissed) > 0 && (
                    <>
                      {" · "}
                      <AcceptRate accepted={most.accepted} dismissed={most.dismissed} />
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <span>{t("summary.noAgent")}</span>
          )}
        </StatCard>
      </div>
    </div>
  );
}
