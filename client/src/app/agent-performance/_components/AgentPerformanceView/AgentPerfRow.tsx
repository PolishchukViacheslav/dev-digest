import Link from "next/link";
import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { AgentStatsRow } from "@devdigest/shared";
import { Badge, Sparkline } from "@devdigest/ui";
import { AcceptRate } from "@/components/AcceptRate/AcceptRate";
import { CostProvenance } from "@/components/CostProvenance/CostProvenance";
import { provenanceOfRuns } from "@/components/CostProvenance/helpers";
import { ProvenanceBadge } from "@/components/CostProvenance/ProvenanceBadge";
import { agentColor, formatSeconds, formatUsdColumn } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { formatLocaleDateTime, formatRelativeTime } from "@/lib/formatters";
import { type StatsWindowParam, windowSearchParams } from "@/lib/statsWindow";
import { AgentTile } from "./AgentTile";
import { ROW_SPARK } from "./constants";
import { recentSummary, showsTrend } from "./helpers";
import { TrendArrow } from "./TrendArrow";
import { s } from "./styles";

type AgentPerfRowProps = {
  row: AgentStatsRow;
  window: StatsWindowParam;
  expanded: boolean;
  onToggle: () => void;
};

/** The agent's Stats tab on the same window (APD-AC17). */
function statsHref(agentId: string, window: StatsWindowParam): string {
  const params = windowSearchParams(window, new URLSearchParams({ tab: "stats" }));
  return `/agents/${encodeURIComponent(agentId)}?${params.toString()}`;
}

/** One agent in the table. The name button covers the row, so a click anywhere or Enter toggles the
 *  detail line without a request (APD-AC16); "View" opens the agent's Stats tab. An agent without runs
 *  reads "No runs in this period" with "—" in every figure column (APD-AC14). */
export function AgentPerfRow({ row, window, expanded, onToggle }: AgentPerfRowProps) {
  const t = useTranslations("agentPerformance");
  const format = useFormatter();
  const detailId = useId();
  const [hover, setHover] = useState(false);
  const ran = row.runs > 0;

  return (
    <>
      <tr style={s.row(hover)} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        <td style={s.td}>
          <div style={s.agentCell}>
            <AgentTile agentId={row.agent_id} />
            <div style={s.agentText}>
              {ran ? (
                <button
                  type="button"
                  className="dd-stretch"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={onToggle}
                  style={s.nameBtn}
                >
                  {row.name}
                </button>
              ) : (
                <span style={s.nameBtn}>{row.name}</span>
              )}
              {!ran && <span style={s.lastRun}>{t("table.noRuns")}</span>}
            </div>
            {!row.enabled && <Badge color="var(--text-muted)">{t("table.disabled")}</Badge>}
          </div>
        </td>
        <td className="tnum" style={s.td}>
          {ran ? format.number(row.runs) : NO_VALUE}
        </td>
        <td style={s.td}>
          {ran ? (
            <span style={s.costCell}>
              <span className="mono tnum">{formatUsdColumn(row.avg_cost_usd)}</span>
              <CostProvenance summary={row.cost} variant="compact" />
            </span>
          ) : (
            NO_VALUE
          )}
        </td>
        <td className="tnum" style={s.td}>
          {ran && row.avg_duration_ms != null
            ? t("table.seconds", { seconds: formatSeconds(row.avg_duration_ms) })
            : NO_VALUE}
        </td>
        <td style={s.td}>
          {ran ? (
            <AcceptRate
              accepted={row.accepted}
              dismissed={row.dismissed}
              trailing={
                showsTrend(row) ? (
                  <TrendArrow rate={row.accept_rate} prev={row.accept_rate_prev} />
                ) : undefined
              }
            />
          ) : (
            NO_VALUE
          )}
        </td>
        <td
          style={{ ...s.td, ...s.lastRun }}
          title={row.last_run_at ? formatLocaleDateTime(row.last_run_at) : undefined}
        >
          {ran && row.last_run_at ? formatRelativeTime(row.last_run_at) : NO_VALUE}
        </td>
        <td style={s.td}>
          <Link
            href={statsHref(row.agent_id, window)}
            aria-label={t("table.viewLabel", { name: row.name })}
            style={s.viewLink}
          >
            {t("table.view")}
          </Link>
        </td>
      </tr>
      {expanded && ran && (
        <tr>
          <td colSpan={7} style={s.detailCell}>
            <RowDetail id={detailId} row={row} />
          </td>
        </tr>
      )}
    </>
  );
}

/** "last 5 runs · avg 6.2s · $0.04 (billed)", the duration sparkline and the local / CI split, all from
 *  the response already on screen. */
function RowDetail({ id, row }: { id: string; row: AgentStatsRow }) {
  const t = useTranslations("agentPerformance");
  const recent = recentSummary(row.recent);
  const provenance = provenanceOfRuns(row.recent);
  const duration =
    recent.avgDurationMs == null
      ? NO_VALUE
      : t("table.seconds", { seconds: formatSeconds(recent.avgDurationMs) });

  return (
    <div id={id} style={s.detail}>
      {recent.durationsSec.length > 1 && (
        <figure style={s.figure}>
          <Sparkline
            data={recent.durationsSec}
            color={agentColor(row.agent_id)}
            w={ROW_SPARK.w}
            h={ROW_SPARK.h}
          />
          <figcaption className="dd-sr-only">
            {t("expanded.spark", { values: recent.durationsSec.map((v) => v.toFixed(1)).join(", ") })}
          </figcaption>
        </figure>
      )}
      <span style={s.detailLine}>
        {t("expanded.lastRuns", { count: recent.count })} ·{" "}
        <span className="mono">
          {t("expanded.averages", { duration, cost: formatUsdColumn(recent.avgCostUsd) })}
        </span>
        {provenance && <ProvenanceBadge provenance={provenance} variant="compact" />}
      </span>
      <span>{t("expanded.sources", { local: row.runs_local, ci: row.runs_ci })}</span>
    </div>
  );
}
