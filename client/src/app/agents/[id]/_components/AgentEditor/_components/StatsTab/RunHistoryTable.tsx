import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { Badge } from "@devdigest/ui";
import { RunCostSource } from "@/components/CostProvenance/RunCostSource";
import { formatUsd } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { traceHref } from "@/lib/traceLink";
import { formatRunStamp, formatTokenTotal } from "./helpers";
import { s } from "./styles";

type RunRow = AgentStats["run_history"][number];

const SOURCE_BADGE = {
  local: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
  ci: { color: "var(--warn)", bg: "var(--warn-bg)" },
} as const satisfies Record<RunRow["source"], { color: string; bg: string }>;

/** The window's 20 newest runs, local and CI, each with a link that opens its trace on this page
 *  (`?trace=<runId>`, CI-AC29, Q24). */
export function RunHistoryTable({ runs }: { runs: RunRow[] }) {
  const t = useTranslations("agentPerformance.statsTab");
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";

  if (runs.length === 0) return <p style={s.muted}>{t("historyEmpty")}</p>;

  return (
    <div style={s.tableWrap}>
      <table style={s.table}>
        <thead>
          <tr>
            <th scope="col" style={s.th}>
              {t("columns.timestamp")}
            </th>
            <th scope="col" style={s.th}>
              {t("columns.pr")}
            </th>
            <th scope="col" style={s.th}>
              {t("columns.tokens")}
            </th>
            <th scope="col" style={s.th}>
              {t("columns.cost")}
            </th>
            <th scope="col" style={s.th}>
              {t("columns.findings")}
            </th>
            <th scope="col" style={s.th}>
              {t("columns.source")}
            </th>
            <th scope="col" style={s.th}>
              <span className="dd-sr-only">{t("columns.trace")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => {
            const badge = SOURCE_BADGE[run.source];
            return (
              <tr key={run.run_id}>
                <td className="mono" style={s.stampTd}>
                  {formatRunStamp(run.ran_at)}
                </td>
                <td className="mono" style={s.prTd} title={run.repo ?? undefined}>
                  {run.pr_number == null ? NO_VALUE : t("prNumber", { number: run.pr_number })}
                </td>
                <td className="mono tnum" style={s.td}>
                  {formatTokenTotal(run.tokens)}
                </td>
                <td className="mono tnum" style={s.td}>
                  {formatUsd(run.cost_usd)} <RunCostSource source={run.cost_source} />
                </td>
                <td className="tnum" style={s.td}>
                  {run.findings_count ?? NO_VALUE}
                </td>
                <td style={s.td}>
                  <Badge color={badge.color} bg={badge.bg}>
                    {t(`source.${run.source}`)}
                  </Badge>
                </td>
                <td style={s.td}>
                  <Link
                    href={traceHref(pathname ?? "", search, run.run_id)}
                    scroll={false}
                    className="mono"
                    style={s.traceLink}
                  >
                    {t("viewTrace")}
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
