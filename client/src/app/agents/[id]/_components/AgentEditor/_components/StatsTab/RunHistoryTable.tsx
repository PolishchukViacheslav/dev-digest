import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { Badge } from "@devdigest/ui";
import { formatUsd } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { useRepos } from "@/lib/hooks/core";
import { formatRunStamp, formatTokenTotal, runTraceHref } from "./helpers";
import { s } from "./styles";

type RunRow = AgentStats["run_history"][number];

const SOURCE_BADGE = {
  local: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
  ci: { color: "var(--warn)", bg: "var(--warn-bg)" },
} as const satisfies Record<RunRow["source"], { color: string; bg: string }>;

/** The agent's 20 newest runs, local and CI, each with a link to its trace (CI-AC29, Q24). */
export function RunHistoryTable({ runs }: { runs: RunRow[] }) {
  const t = useTranslations("agentPerformance.statsTab");
  // "View trace" opens the PR page's trace drawer, which needs the repository id.
  const { data: repos } = useRepos();
  const repoIdByName = new Map((repos ?? []).map((r) => [r.full_name, r.id]));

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
            const href = runTraceHref(run, repoIdByName);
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
                  {formatUsd(run.cost_usd)}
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
                  {href ? (
                    <Link href={href} className="mono" style={s.traceLink}>
                      {t("viewTrace")}
                    </Link>
                  ) : (
                    <span className="mono" style={s.traceNone} title={t("traceUnavailable")}>
                      {NO_VALUE}
                      <span className="dd-sr-only">{t("traceUnavailable")}</span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
