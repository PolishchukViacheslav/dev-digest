import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AgentStatsRow } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import type { StatsWindowParam } from "@/lib/statsWindow";
import { AgentPerfRow } from "./AgentPerfRow";
import { SORT_KEYS, type SortKey } from "./constants";
import { sortRows } from "./helpers";
import { s } from "./styles";
import { useTableSort } from "./useTableSort";

const LABEL_KEY = {
  agent: "agent",
  runs: "runs",
  cost: "avgCost",
  duration: "avgDuration",
  accept: "accept",
  last: "lastRun",
} as const satisfies Record<SortKey, string>;

/** One row per agent, sorted in the browser (default accept rate descending); one row expanded at a
 *  time. Each column title is a button in a `<th aria-sort>`; the sort lives in the URL (APD-AC15). */
export function AgentPerfTable({
  rows,
  window,
  deletedRuns,
}: {
  rows: AgentStatsRow[];
  /** The window in the page URL; "View" carries it to the agent's Stats tab. */
  window: StatsWindowParam;
  /** Runs of deleted agents: counted in TOTAL RUNS but without a row. */
  deletedRuns: number;
}) {
  const t = useTranslations("agentPerformance.table");
  const { sort, activate } = useTableSort();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const ordered = sortRows(rows, sort.sort, sort.dir);
  const label = (key: SortKey) => t(LABEL_KEY[key]);

  return (
    <div style={s.tableWrap}>
      <div style={s.table}>
        <table style={s.grid}>
          <thead>
            <tr>
              {SORT_KEYS.map((key) => {
                const active = sort.sort === key;
                const Arrow = sort.dir === "asc" ? Icon.ArrowUp : Icon.ArrowDown;
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    style={s.th}
                  >
                    <button
                      type="button"
                      aria-label={t("sortBy", { column: label(key) })}
                      onClick={() => activate(key)}
                      style={s.sortButton(active)}
                    >
                      {label(key)}
                      {active && <Arrow aria-hidden="true" size={11} />}
                    </button>
                  </th>
                );
              })}
              <th scope="col" style={s.th}>
                <span className="dd-sr-only">{t("view")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((row) => (
              <AgentPerfRow
                key={row.agent_id}
                row={row}
                window={window}
                expanded={expandedId === row.agent_id}
                onToggle={() => setExpandedId((cur) => (cur === row.agent_id ? null : row.agent_id))}
              />
            ))}
          </tbody>
        </table>
      </div>
      {deletedRuns > 0 && <p style={s.note}>{t("deletedNote", { count: deletedRuns })}</p>}
    </div>
  );
}
