"use client";

import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatPct, passLabel } from "@/lib/evalFormat";
import { formatRunTime } from "./helpers";
import { s } from "./styles";

/** Recent runs of every agent, newest first, with their status. */
export function RecentRunsTable({ runs }: { runs: EvalRunSummary[] }) {
  const t = useTranslations("eval");
  if (runs.length === 0) return <p style={s.meta}>{t("dashboard.emptyRuns")}</p>;

  return (
    <table style={s.table}>
      <thead>
        <tr>
          <th style={s.th} scope="col">{t("dashboard.recentRuns")}</th>
          <th style={s.th} scope="col">{t("runs.columns.started")}</th>
          <th style={s.th} scope="col">{t("runs.columns.status")}</th>
          <th style={s.th} scope="col">{t("runs.columns.version")}</th>
          <th style={s.th} scope="col">{t("runs.columns.recall")}</th>
          <th style={s.th} scope="col">{t("runs.columns.precision")}</th>
          <th style={s.th} scope="col">{t("runs.columns.citation")}</th>
          <th style={s.th} scope="col">{t("runs.columns.pass")}</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => (
          <tr key={r.id}>
            <td style={s.td}>{r.agent_name}</td>
            <td style={s.td}>{formatRunTime(r.started_at)}</td>
            <td style={s.td}>{t(`common.runStatus.${r.status}`)}</td>
            <td style={s.td}>{t("runs.version", { version: r.agent_version })}</td>
            <td style={s.td}>{formatPct(r.metrics?.recall)}</td>
            <td style={s.td}>{formatPct(r.metrics?.precision)}</td>
            <td style={s.td}>{formatPct(r.metrics?.citation_pass_rate)}</td>
            <td style={s.td}>{passLabel(r.metrics)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
