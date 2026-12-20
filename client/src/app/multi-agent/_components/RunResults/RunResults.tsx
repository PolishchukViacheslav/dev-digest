/* RunResults — the results of one multi-agent run: header (title, recent runs, Configure run, Start new
   review, Columns / Tabs toggle), the meta row, the chosen view, "Where agents disagree" and, when
   `?trace=` names an agent run of this result, the shared run-trace drawer. The run itself is loaded by
   the page; this component adds the PR's persisted findings for the Tabs view and the drawer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, SelectInput } from "@devdigest/ui";
import type { FindingRecord, MultiAgentRun, MultiAgentRunSummary } from "@devdigest/shared";
import RunTraceDrawer from "@/components/RunTraceDrawer/RunTraceDrawer";
import { usePrReviews } from "@/lib/hooks/reviews";
import { formatCost, NO_VALUE } from "@/lib/format";
import { RESULT_VIEWS, type ResultView } from "../../constants";
import { finishedCount, formatRunTime, formatSeconds, totalCost } from "../../helpers";
import { ColumnsView } from "../ColumnsView/ColumnsView";
import { Disagreements } from "../Disagreements/Disagreements";
import { TabsView } from "../TabsView/TabsView";
import { s } from "./styles";

export interface RunResultsProps {
  run: MultiAgentRun;
  /** The most recent runs, newest first (the "Recent runs" select). */
  recent: MultiAgentRunSummary[];
  /** Agent ids in creation order: an agent's colour follows its position. */
  agentOrder: readonly string[];
  view: ResultView;
  /** The agent run whose trace is open (`?trace=`), or null. */
  traceRunId: string | null;
  onView: (view: ResultView) => void;
  /** "Configure run": opens Configure run with this run's PR and agents. */
  onConfigure: () => void;
  /** "Start new review": opens a blank Configure run. */
  onStartNew: () => void;
  onSelectRun: (runId: string) => void;
  /** Opens (a run id) or closes (null) the trace drawer. */
  onTrace: (runId: string | null) => void;
}

export function RunResults({
  run,
  recent,
  agentOrder,
  view,
  traceRunId,
  onView,
  onConfigure,
  onStartNew,
  onSelectRun,
  onTrace,
}: RunResultsProps) {
  const t = useTranslations("runs");
  const { data: reviews, refetch } = usePrReviews(run.pr_id);

  // Findings of the agent runs: filled in as the runs finish, so reload the PR's reviews when a status changes.
  const statusKey = run.columns.map((c) => `${c.run_id}:${c.status}`).join("|");
  const lastStatusKey = React.useRef(statusKey);
  React.useEffect(() => {
    if (lastStatusKey.current === statusKey) return;
    lastStatusKey.current = statusKey;
    void refetch();
  }, [statusKey, refetch]);

  const findingsByRun = React.useMemo(() => {
    const byRun = new Map<string, FindingRecord[]>();
    for (const review of reviews ?? []) {
      if (!review.run_id) continue;
      byRun.set(review.run_id, [...(byRun.get(review.run_id) ?? []), ...review.findings]);
    }
    return byRun;
  }, [reviews]);

  const traceColumn = traceRunId ? run.columns.find((c) => c.run_id === traceRunId) : undefined;
  const seconds = formatSeconds(run.total_duration_ms) ?? NO_VALUE;
  const cost = totalCost(run);
  const finished = finishedCount(run.columns);
  const columnAgentIds = run.columns.map((c) => c.agent_id);

  // The recent list may not contain this run (opened by link): keep it selectable.
  const options = recent.some((r) => r.id === run.id) ? recent : [run, ...recent];

  return (
    <div style={s.page}>
      <header style={s.header}>
        <div style={s.titleBlock}>
          <Icon.Users aria-hidden="true" size={20} style={{ color: "var(--accent)", alignSelf: "center" }} />
          <h1 style={s.title}>{t("page.title")}</h1>
          <span style={s.subtitle}>{t("page.selectedAgents", { count: run.agent_count })}</span>
        </div>
        <div style={s.controls}>
          <div className="dd-select-ellipsis" style={s.recent}>
            <SelectInput
              mono={false}
              aria-label={t("page.recentRuns")}
              value={run.id}
              onChange={onSelectRun}
              options={options.map((r) => ({
                value: r.id,
                label: t("page.recentItem", {
                  repo: r.repo_full_name,
                  number: r.pr_number ?? 0,
                  time: formatRunTime(r.ran_at),
                  count: r.agent_count,
                }),
              }))}
            />
          </div>
          <Button
            kind="secondary"
            size="sm"
            icon="Settings"
            title={t("page.configureTooltip")}
            onClick={onConfigure}
          >
            {t("page.configureRun")}
          </Button>
          <Button kind="primary" size="sm" icon="Plus" onClick={onStartNew}>
            {t("page.startNew")}
          </Button>
          <fieldset aria-label={t("page.viewLabel")} style={s.segment}>
            {RESULT_VIEWS.map((v) => (
              <Button
                key={v}
                kind="tertiary"
                size="sm"
                active={view === v}
                aria-pressed={view === v}
                onClick={() => onView(v)}
              >
                {t(`page.view.${v}`)}
              </Button>
            ))}
          </fieldset>
        </div>
      </header>

      <div style={s.meta}>
        <span className="mono" style={s.metaNumber}>
          {t("page.crumbPr", { number: run.pr_number ?? 0 })}
        </span>
        <span style={s.metaTitle}>{run.pr_title}</span>
        <span className="tnum" style={s.metaStats}>
          <Icon.Cpu aria-hidden="true" size={14} style={{ color: "var(--accent)" }} />
          <span>
            {t("page.meta", { count: run.agent_count, seconds })}
            {" · "}
            {cost.kind === "unknown" && NO_VALUE}
            {cost.kind === "exact" && formatCost(cost.usd)}
            {cost.kind === "partial" && (
              <span
                style={s.cost}
                title={t("page.costPartialHint", { agents: cost.unknownAgents.join(", ") })}
              >
                {t("page.costAtLeast", { cost: formatCost(cost.usd) })}
              </span>
            )}
          </span>
        </span>
      </div>

      {/* Announced politely when a status changes; the text is derived from the current statuses. */}
      <div role="status" aria-live="polite" className="dd-sr-only">
        {t("page.live", { done: finished, total: run.columns.length, status: run.status })}
      </div>

      {view === "tabs" ? (
        <TabsView
          columns={run.columns}
          agentOrder={agentOrder}
          findingsByRun={findingsByRun}
          prId={run.pr_id}
          prNumber={run.pr_number}
          repoFullName={run.repo_full_name}
          onTrace={onTrace}
        />
      ) : (
        <ColumnsView columns={run.columns} agentOrder={agentOrder} onTrace={onTrace} />
      )}

      <Disagreements conflicts={run.conflicts} agentOrder={agentOrder} columnAgentIds={columnAgentIds} />

      {traceColumn && (
        <RunTraceDrawer
          // Keyed by run: switching ?trace= starts from a fresh drawer.
          key={traceColumn.run_id}
          runId={traceColumn.run_id}
          agentName={traceColumn.agent_name}
          prNumber={run.pr_number}
          findings={findingsByRun.get(traceColumn.run_id) ?? []}
          running={traceColumn.status === "running"}
          onClose={() => onTrace(null)}
        />
      )}
    </div>
  );
}
