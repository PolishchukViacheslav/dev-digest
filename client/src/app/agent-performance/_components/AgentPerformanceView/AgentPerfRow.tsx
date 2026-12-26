import Link from "next/link";
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { AgentStatsRow } from "@devdigest/shared";
import { Badge, Sparkline } from "@devdigest/ui";
import { AcceptRate } from "@/components/AcceptRate/AcceptRate";
import { agentColor, formatSeconds, formatUsd } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { formatLocaleDateTime, formatRelativeTime } from "@/lib/formatters";
import { AgentTile } from "./AgentTile";
import { ROW_SPARK } from "./constants";
import { recentSummary } from "./helpers";
import { TrendArrow } from "./TrendArrow";
import { s } from "./styles";

type AgentPerfRowProps = {
  row: AgentStatsRow;
  expanded: boolean;
  onToggle: () => void;
};

/** One agent in the Agent Performance table. The name button covers the row, so a click anywhere
 *  or Enter toggles the detail line (CI-AC31); "View" opens the agent's Stats tab (CI-AC30). */
export function AgentPerfRow({ row, expanded, onToggle }: AgentPerfRowProps) {
  const t = useTranslations("agentPerformance");
  const detailId = useId();
  const [hover, setHover] = useState(false);
  const seconds = formatSeconds(row.avg_duration_ms);

  return (
    <li style={s.row}>
      <div
        style={s.rowGrid(hover)}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
      >
        <div style={s.agentCell}>
          <AgentTile agentId={row.agent_id} />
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
          {!row.enabled && <Badge color="var(--text-muted)">{t("table.disabled")}</Badge>}
        </div>
        <span className="tnum" style={s.cell}>
          {row.runs}
        </span>
        <span className="mono tnum" style={s.cell}>
          {formatUsd(row.avg_cost_usd)}
        </span>
        <span className="tnum" style={s.cell}>
          {row.avg_duration_ms == null ? NO_VALUE : t("table.seconds", { seconds })}
        </span>
        <span style={s.cell}>
          <AcceptRate
            accepted={row.accepted}
            dismissed={row.dismissed}
            untriaged={row.pending}
            layout="stacked"
            trailing={<TrendArrow rate={row.accept_rate} prev={row.accept_rate_prev} />}
          />
        </span>
        <span style={s.lastRun} title={row.last_run_at ? formatLocaleDateTime(row.last_run_at) : undefined}>
          {row.last_run_at ? formatRelativeTime(row.last_run_at) : NO_VALUE}
        </span>
        <Link
          href={`/agents/${row.agent_id}?tab=stats`}
          className="mono"
          aria-label={t("table.viewLabel", { name: row.name })}
          style={s.viewLink}
        >
          {t("table.view")}
        </Link>
      </div>
      {expanded && <RowDetail id={detailId} row={row} />}
    </li>
  );
}

/** "last 5 runs · avg 6.2s · $0.04", the duration sparkline and the local / CI split. */
function RowDetail({ id, row }: { id: string; row: AgentStatsRow }) {
  const t = useTranslations("agentPerformance");
  const recent = recentSummary(row.recent);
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
      {recent.count === 0 ? (
        <span>{t("expanded.noRuns")}</span>
      ) : (
        <span>
          {t("expanded.lastRuns", { count: recent.count })} ·{" "}
          <span className="mono">
            {t("expanded.averages", { duration, cost: formatUsd(recent.avgCostUsd) })}
          </span>
        </span>
      )}
      <span>{t("expanded.sources", { local: row.runs_local, ci: row.runs_ci })}</span>
    </div>
  );
}
