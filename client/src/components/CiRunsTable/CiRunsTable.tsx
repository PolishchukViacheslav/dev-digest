"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { CiRun } from "@devdigest/shared";
import { SeverityBadge } from "@devdigest/ui";
import { formatRelativeTime } from "@/lib/formatters";
import { traceHref } from "@/lib/traceLink";
import { s } from "./styles";

/** CI Runs table — displays runs with status, findings, cost and links. */
export function CiRunsTable({ runs }: { runs: CiRun[] }) {
  const t = useTranslations("ci.runs");
  const pathname = usePathname();
  const searchParams = useSearchParams();

  if (runs.length === 0) return null;

  return (
    <table style={s.table}>
      <thead>
        <tr>
          <th style={s.th} scope="col">
            {t("table.timestamp")}
          </th>
          <th style={s.th} scope="col">
            {t("table.pullRequest")}
          </th>
          <th style={s.th} scope="col">
            {t("table.source")}
          </th>
          <th style={s.th} scope="col">
            {t("table.findings")}
          </th>
          <th style={s.th} scope="col">
            {t("table.cost")}
          </th>
          <th style={s.th} scope="col">
            {t("table.status")}
          </th>
          <th style={s.th} scope="col" />
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <tr key={run.id}>
            <td style={s.td}>{formatRelativeTime(run.ran_at)}</td>
            <td style={s.td}>
              <div style={s.prColumn}>
                <div style={s.prNumber}>#{run.pr_number}</div>
                <div style={s.prTitle}>{run.pr_title}</div>
              </div>
            </td>
            <td style={s.td}>{run.source}</td>
            <td style={s.td}>
              {run.findings_count === 0 ? (
                "—"
              ) : (
                <div style={s.findingsGroup}>
                  {run.findings.critical > 0 && (
                    <span key="crit">
                      <SeverityBadge severity="CRITICAL" count={run.findings.critical} />
                    </span>
                  )}
                  {run.findings.warning > 0 && (
                    <span key="warn">
                      <SeverityBadge severity="WARNING" count={run.findings.warning} />
                    </span>
                  )}
                  {run.findings.suggestion > 0 && (
                    <span key="sugg">
                      <SeverityBadge severity="SUGGESTION" count={run.findings.suggestion} />
                    </span>
                  )}
                </div>
              )}
            </td>
            <td style={s.td}>{run.cost_usd ? `$${run.cost_usd.toFixed(2)}` : "—"}</td>
            <td style={s.td}>
              <div style={s.statusBadge(run.status)}>{t(`status.${run.status}`)}</div>
            </td>
            <td style={s.actions}>
              <Link href={traceHref(pathname, searchParams.toString(), run.run_id)}>{t("view")}</Link>
              {run.actions_run_url?.startsWith("https://github.com/") && (
                <>
                  {" · "}
                  <a
                    href={run.actions_run_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    style={s.actionLink}
                  >
                    GitHub
                  </a>
                </>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
