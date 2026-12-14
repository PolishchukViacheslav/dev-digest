"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatPct, passLabel } from "@/lib/evalFormat";
import { formatCost, NO_VALUE } from "@/lib/format";
import { formatDuration, formatStarted } from "./helpers";
import { s } from "./styles";

type RunHistoryTableProps = {
  runs: EvalRunSummary[];
  selected: string[];
  onToggle: (runId: string) => void;
  onCompare: () => void;
};

const COLUMNS = ["started", "status", "version", "model", "dataset", "recall", "precision", "citation", "pass", "cost", "duration"] as const;

/** Newest first. Compare needs exactly two finished runs ticked. */
export function RunHistoryTable({ runs, selected, onToggle, onCompare }: RunHistoryTableProps) {
  const t = useTranslations("eval.runs");
  const tc = useTranslations("eval.common");
  const picked = runs.filter((r) => selected.includes(r.id));
  const canCompare = picked.length === 2 && picked.every((r) => r.status !== "running");

  return (
    <section style={s.section} aria-label={t("title")}>
      <div style={s.toolbar}>
        <h2 style={s.h2}>{t("title")}</h2>
        <span style={{ ...s.muted, ...s.spacer }}>{t("selected", { count: selected.length })}</span>
        <Button size="sm" disabled={!canCompare} onClick={onCompare}>
          {t("compare")}
        </Button>
      </div>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th} />
            {COLUMNS.map((c) => (
              <th key={c} style={s.th} scope="col">
                {t(`columns.${c}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const time = formatStarted(r.started_at);
            const m = r.metrics;
            const running = r.status === "running";
            return (
              <tr key={r.id}>
                <td style={s.td}>
                  <input
                    type="checkbox"
                    checked={selected.includes(r.id)}
                    onChange={() => onToggle(r.id)}
                    aria-label={t("selectRun", { version: r.agent_version, time })}
                  />
                </td>
                <td style={s.td}>{time}</td>
                <td style={s.td}>
                  {tc(`runStatus.${r.status}`)}
                  {running && ` ${t("progress", { done: r.progress.done, total: r.progress.total })}`}
                </td>
                <td style={s.td}>{t("version", { version: r.agent_version })}</td>
                <td style={{ ...s.td, ...s.mono }}>{r.model}</td>
                <td style={{ ...s.td, ...s.mono }}>{r.dataset.short}</td>
                <td style={s.td}>{formatPct(m?.recall)}</td>
                <td style={s.td}>{formatPct(m?.precision)}</td>
                <td style={s.td}>{formatPct(m?.citation_pass_rate)}</td>
                <td style={s.td}>{passLabel(m)}</td>
                <td style={s.td}>{formatCost(r.cost_usd)}</td>
                <td style={s.td}>{formatDuration(r.duration_ms) ?? NO_VALUE}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
