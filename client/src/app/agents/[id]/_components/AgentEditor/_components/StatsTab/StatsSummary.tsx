import { useFormatter, useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { AcceptRate } from "@/components/AcceptRate/AcceptRate";
import { AcceptRateBasedOn } from "@/components/AcceptRate/AcceptRateBasedOn";
import { CostProvenance } from "@/components/CostProvenance/CostProvenance";
import { RunsWithoutCost } from "@/components/CostProvenance/RunsWithoutCost";
import { StatCard } from "@/components/StatCard/StatCard";
import {
  acceptRateOf,
  costDelta,
  costDeltaColor,
  decidedOf,
  formatSeconds,
  formatUsd,
  formatUsdDelta,
  toPercent,
} from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { s } from "./styles";

/** The four KPI cards of the selected window, local and CI runs together (APD-AC19). */
export function StatsSummary({ stats }: { stats: AgentStats }) {
  const t = useTranslations("agentPerformance.statsTab");
  const tSummary = useTranslations("agentPerformance.summary");
  const format = useFormatter();
  const delta = costDelta(stats.avg_cost_usd, stats.avg_cost_prev_usd);
  const rate = acceptRateOf(stats.accepted, stats.dismissed);
  const series = stats.runs_series.map((p) => p.value);

  return (
    <div className="dd-kpi-frame">
      <div className="dd-kpi-row" style={s.cards}>
        <StatCard
          label={tSummary("totalRuns")}
          value={format.number(stats.runs)}
          spark={{
            data: series,
            description: tSummary("runsSeries", {
              unit: stats.window.series_unit,
              values: series.join(", "),
            }),
          }}
        >
          <span>{t("runSources", { local: stats.runs_local, ci: stats.runs_ci })}</span>
        </StatCard>
        <StatCard
          label={t("avgCost")}
          value={formatUsd(stats.avg_cost_usd)}
          badge={<CostProvenance summary={stats.cost} />}
          delta={
            delta === null
              ? null
              : {
                  text: formatUsdDelta(delta),
                  color: costDeltaColor(delta),
                  description: tSummary("costDelta", {
                    delta: formatUsdDelta(delta),
                    days: stats.window.days,
                  }),
                }
          }
          deltaUnavailable={tSummary("noHistory")}
        >
          <RunsWithoutCost count={stats.cost.runs_without_cost} />
        </StatCard>
        <StatCard
          label={t("avgDuration")}
          value={formatSeconds(stats.avg_latency_ms)}
          suffix={stats.avg_latency_ms == null ? undefined : "s"}
        />
        <StatCard
          label={t("acceptRate")}
          value={rate === null ? NO_VALUE : toPercent(rate)}
          suffix={rate === null ? undefined : "%"}
          ring={rate === null ? null : toPercent(rate)}
        >
          <AcceptRate accepted={stats.accepted} dismissed={stats.dismissed} />
          <AcceptRateBasedOn decided={decidedOf(stats.accepted, stats.dismissed)} undecided={stats.pending} />
        </StatCard>
      </div>
    </div>
  );
}
