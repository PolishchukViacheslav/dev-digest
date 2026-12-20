import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AgentStatsRow } from "@devdigest/shared";
import { AgentPerfRow } from "./AgentPerfRow";
import { s } from "./styles";

/** One row per agent, accept rate descending as served (CI-AC30); one row expanded at a time. */
export function AgentPerfTable({ rows, days }: { rows: AgentStatsRow[]; days: number }) {
  const t = useTranslations("agentPerformance.table");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div style={s.table}>
      {/* Column titles for sighted users; each row reads as name button, figures, then "View". */}
      <div aria-hidden="true" style={s.headRow}>
        <span>{t("agent")}</span>
        <span>{t("runs", { days })}</span>
        <span>{t("avgCost")}</span>
        <span>{t("avgDuration")}</span>
        <span>{t("accept")}</span>
        <span>{t("lastRun")}</span>
        <span />
      </div>
      <ul style={s.list}>
        {rows.map((row) => (
          <AgentPerfRow
            key={row.agent_id}
            row={row}
            expanded={expandedId === row.agent_id}
            onToggle={() => setExpandedId((cur) => (cur === row.agent_id ? null : row.agent_id))}
          />
        ))}
      </ul>
    </div>
  );
}
