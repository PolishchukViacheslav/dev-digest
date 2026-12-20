/* ConfigureRun — step 1 picks a pull request of the active repository, step 2 the agents to run on it, then
   "Run multi-agent review" starts one parallel run and the page opens its results. Step 2 stays grey, with a
   "Pick a pull request first" box instead of the agent cards, until a PR is chosen. Agent text is rendered
   as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, Icon, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useActiveRepo } from "@/lib/repo-context";
import { usePulls } from "@/lib/hooks/core";
import { useGetAgentEstimates } from "@/lib/hooks/useGetAgentEstimates";
import { useStartMultiAgentRun } from "@/lib/hooks/useStartMultiAgentRun";
import { formatCost, NO_VALUE } from "@/lib/format";
import { agentColor, formatSeconds } from "../../helpers";
import { estimateLine, reviewablePrs, runLabel, selectedAgentIds } from "./helpers";
import { s } from "./styles";

export interface ConfigureRunProps {
  /** Enabled agents, in list order. */
  agents: Agent[];
  /** Agent ids in creation order: an agent's colour follows its position. */
  agentOrder: readonly string[];
  /** PR chosen up front (`?pr=`), or null. */
  preselectedPrId: string | null;
  /** Agents checked up front (`?agents=`); empty = every agent. */
  preselectedAgentIds: string[];
  /** The run was created: open its results. */
  onStarted: (multiRunId: string) => void;
}

export function ConfigureRun({ agents, agentOrder, preselectedPrId, preselectedAgentIds, onStarted }: ConfigureRunProps) {
  const t = useTranslations("runs.page.configure");
  const { activeRepo } = useActiveRepo();
  const pulls = usePulls(activeRepo?.id);
  const { data: estimates } = useGetAgentEstimates();
  const start = useStartMultiAgentRun();
  const [prId, setPrId] = React.useState(preselectedPrId ?? "");
  // The agents the user picked by hand; until then the URL's (or every) agent is selected.
  const [picked, setPicked] = React.useState<ReadonlySet<string> | null>(null);

  const prs = reviewablePrs(pulls.data);
  const selected = selectedAgentIds(agents, picked, preselectedAgentIds);
  const hasPr = prId !== "";
  const allOn = agents.length > 0 && selected.length === agents.length;
  const chosenPr = prs.find((p) => p.id === prId);
  const label = runLabel(selected.length);
  const estimate = estimateLine(selected, estimates);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  const run = () => {
    if (!hasPr || selected.length === 0 || start.isPending) return;
    start.mutate(
      { prId, agentIds: selected, syncFirst: true },
      { onSuccess: (res) => res.multi_run_id && onStarted(res.multi_run_id) },
    );
  };

  return (
    <div style={s.page}>
      <h1 style={s.title}>{t("title")}</h1>
      <p style={s.subtitle}>{t("subtitle")}</p>

      <section aria-labelledby="mar-step-pr">
        <div style={s.stepHeader}>
          <span aria-hidden="true" style={s.stepNumber(true)}>
            1
          </span>
          <h2 id="mar-step-pr" style={s.stepTitle(true)}>
            {t("stepPr")}
          </h2>
        </div>
        <div style={s.stepBody}>
          {pulls.isLoading ? (
            <Skeleton height={40} />
          ) : pulls.isError ? (
            <div role="alert" style={s.error}>
              {t("prsError")}
            </div>
          ) : prs.length === 0 ? (
            <div style={s.note}>{t("noPrs")}</div>
          ) : (
            <Dropdown
              width={420}
              items={prs.map((p) => ({
                label: t("prItem", { number: p.number, title: p.title }),
                icon: "GitPullRequest",
                onClick: () => setPrId(p.id),
              }))}
              trigger={(props) => (
                <Button {...props} kind="secondary" icon="GitPullRequest" iconRight="ChevronDown">
                  {chosenPr ? t("prItem", { number: chosenPr.number, title: chosenPr.title }) : t("prPlaceholder")}
                </Button>
              )}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="mar-step-agents">
        <div style={s.stepHeader}>
          <span aria-hidden="true" style={s.stepNumber(hasPr)}>
            2
          </span>
          <h2 id="mar-step-agents" style={s.stepTitle(hasPr)}>
            {t("stepAgents")}
          </h2>
          {hasPr && (
            <button
              type="button"
              style={s.linkBtn}
              onClick={() => setPicked(allOn ? new Set() : new Set(agents.map((a) => a.id)))}
            >
              {allOn ? t("clearAll") : t("selectAll")}
            </button>
          )}
        </div>
        {hasPr ? (
          <div style={s.agentList}>
            {agents.map((a, i) => {
              const on = selected.includes(a.id);
              const est = estimates?.find((e) => e.agent_id === a.id);
              const seconds = est && est.sample_runs > 0 ? formatSeconds(est.avg_duration_ms) : null;
              const color = agentColor(a.id, agentOrder, i);
              return (
                <label key={a.id} style={s.agentCard(on, color)}>
                  <input
                    type="checkbox"
                    className="dd-sr-only dd-checkbox-input"
                    checked={on}
                    onChange={() => toggle(a.id)}
                  />
                  <span aria-hidden="true" className="dd-checkbox-box" style={s.checkbox(on, color)}>
                    {on && <Icon.Check size={12} style={s.checkMark} />}
                  </span>
                  <span aria-hidden="true" style={s.iconTile(color)}>
                    <Icon.Cpu size={16} />
                  </span>
                  <span style={s.agentBody}>
                    <span style={s.agentName}>{a.name}</span>
                    {a.description && <span style={s.agentDescription}>{a.description}</span>}
                  </span>
                  <span className="mono tnum" style={s.agentEstimate}>
                    {seconds == null
                      ? t("noHistory")
                      : t("agentEstimate", { seconds, cost: formatCost(est?.avg_cost_usd) })}
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <div style={s.emptyBox}>
            <div aria-hidden="true" style={s.emptyIcon}>
              <Icon.GitPullRequest size={21} style={{ color: "var(--text-muted)" }} />
            </div>
            <div style={s.emptyTitle}>{t("noPrTitle")}</div>
            <p style={s.emptyBody}>{t("noPrBody")}</p>
          </div>
        )}
      </section>

      <div style={s.runBar}>
        <Button
          kind="primary"
          icon="Users"
          loading={start.isPending}
          disabled={!hasPr || selected.length === 0}
          onClick={run}
        >
          {label.key === "select" && t("runSelect")}
          {label.key === "one" && t("runOne")}
          {label.key === "many" && t("runMany", { count: label.count })}
        </Button>
        <div className="mono tnum" style={s.estimate}>
          {!hasPr || selected.length === 0
            ? null
            : estimate
              ? t("estimate", {
                  seconds: formatSeconds(estimate.maxDurationMs) ?? NO_VALUE,
                  cost: formatCost(estimate.costUsd),
                })
              : t("estimateNone")}
        </div>
      </div>
    </div>
  );
}
