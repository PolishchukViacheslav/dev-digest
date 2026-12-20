import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { AcceptRateDenominator } from "@/components/AcceptRate/AcceptRateDenominator";
import { StatCard } from "@/components/StatCard/StatCard";
import {
  acceptRateOf,
  costDelta,
  costDeltaColor,
  formatSeconds,
  formatUsd,
  formatUsdDelta,
  toPercent,
} from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { s } from "./styles";

/** The four KPI cards of the last 30 days, local and CI runs together (CI-AC27). */
export function StatsSummary({ stats }: { stats: AgentStats }) {
  const t = useTranslations("agentPerformance.statsTab");
  const delta = costDelta(stats.avg_cost_usd, stats.avg_cost_prev_usd);
  const rate = acceptRateOf(stats.accepted, stats.dismissed);
  const daily = stats.runs_by_day.map((p) => p.value);

  return (
    <div style={s.cards}>
      <StatCard
        label={t("totalRuns")}
        value={stats.runs}
        spark={{ data: daily, description: t("runsByDay", { values: daily.join(", ") }) }}
      >
        <span>{t("runSources", { local: stats.runs_local, ci: stats.runs_ci })}</span>
      </StatCard>
      <StatCard
        label={t("avgCost")}
        value={formatUsd(stats.avg_cost_usd)}
        delta={
          delta === null
            ? null
            : {
                text: formatUsdDelta(delta),
                color: costDeltaColor(delta),
                description: t("costDelta", { delta: formatUsdDelta(delta) }),
              }
        }
      />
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
        <AcceptRateDenominator
          accepted={stats.accepted}
          dismissed={stats.dismissed}
          untriaged={stats.pending}
        />
      </StatCard>
    </div>
  );
}
