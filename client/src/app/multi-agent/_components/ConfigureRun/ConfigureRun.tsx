/* ConfigureRun — step 1 picks a pull request of the active repository, step 2 the agents to run on it, then
   "Run multi-agent review" starts one parallel run and the page opens its results. Step 2 stays grey until a PR
   is chosen. Agent text is rendered as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Skeleton, SelectInput } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useActiveRepo } from "@/lib/repo-context";
import { usePulls } from "@/lib/hooks/core";
import { useGetAgentEstimates } from "@/lib/hooks/useGetAgentEstimates";
import { useStartMultiAgentRun } from "@/lib/hooks/useStartMultiAgentRun";
import { formatCost, NO_VALUE } from "@/lib/format";
import { formatSeconds } from "../../helpers";
import { estimateLine, reviewablePrs, runLabel, selectedAgentIds } from "./helpers";
import { s } from "./styles";

export interface ConfigureRunProps {
  /** Enabled agents, in list order. */
  agents: Agent[];
  /** PR chosen up front (`?pr=`), or null. */
  preselectedPrId: string | null;
  /** Agents checked up front (`?agents=`); empty = every agent. */
  preselectedAgentIds: string[];
  /** The run was created: open its results. */
  onStarted: (multiRunId: string) => void;
}

export function ConfigureRun({ agents, preselectedPrId, preselectedAgentIds, onStarted }: ConfigureRunProps) {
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

      <section aria-labelledby="mar-step-pr" style={s.step(false)}>
        <div style={s.stepHeader}>
          <span aria-hidden="true" style={s.stepNumber}>
            1
          </span>
          <h2 id="mar-step-pr" style={s.stepTitle}>
            {t("stepPr")}
          </h2>
        </div>
        {pulls.isLoading ? (
          <Skeleton height={40} />
        ) : pulls.isError ? (
          <div role="alert" style={s.error}>
            {t("prsError")}
          </div>
        ) : prs.length === 0 ? (
          <div style={s.note}>{t("noPrs")}</div>
        ) : (
          <SelectInput
            mono={false}
            aria-label={t("stepPr")}
            value={prId}
            onChange={setPrId}
            options={[
              { value: "", label: t("prPlaceholder") },
              ...prs.map((p) => ({ value: p.id, label: t("prItem", { number: p.number, title: p.title }) })),
            ]}
          />
        )}
      </section>

      <section aria-labelledby="mar-step-agents" style={s.step(!hasPr)}>
        <div style={s.stepHeader}>
          <span aria-hidden="true" style={s.stepNumber}>
            2
          </span>
          <h2 id="mar-step-agents" style={s.stepTitle}>
            {t("stepAgents")}
          </h2>
          {!hasPr && <span style={s.stepHint}>{t("pickPrFirst")}</span>}
          <button
            type="button"
            style={s.linkBtn}
            disabled={!hasPr}
            onClick={() => setPicked(new Set(agents.map((a) => a.id)))}
          >
            {t("selectAll")}
          </button>
          <button type="button" style={s.linkBtn} disabled={!hasPr} onClick={() => setPicked(new Set())}>
            {t("clearAll")}
          </button>
        </div>
        <div style={s.agentGrid}>
          {agents.map((a) => {
            const on = selected.includes(a.id);
            const est = estimates?.find((e) => e.agent_id === a.id);
            const seconds = est && est.sample_runs > 0 ? formatSeconds(est.avg_duration_ms) : null;
            return (
              <label key={a.id} style={s.agentCard(on && hasPr, !hasPr)}>
                <input
                  type="checkbox"
                  style={s.checkbox}
                  checked={on}
                  disabled={!hasPr}
                  onChange={() => toggle(a.id)}
                />
                <span style={s.agentBody}>
                  <span style={s.agentName}>{a.name}</span>
                  {a.description && <span style={s.agentDescription}>{a.description}</span>}
                  <span className="tnum" style={s.agentEstimate}>
                    {seconds == null
                      ? t("noHistory")
                      : t("agentEstimate", { seconds, cost: formatCost(est?.avg_cost_usd) })}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </section>

      <div style={s.runBar}>
        <div className="tnum" style={s.estimate}>
          {!hasPr || selected.length === 0
            ? null
            : estimate
              ? t("estimate", {
                  seconds: formatSeconds(estimate.maxDurationMs) ?? NO_VALUE,
                  cost: formatCost(estimate.costUsd),
                })
              : t("estimateNone")}
        </div>
        <Button
          kind="primary"
          icon="Play"
          loading={start.isPending}
          disabled={!hasPr || selected.length === 0}
          onClick={run}
        >
          {label.key === "select" && t("runSelect")}
          {label.key === "one" && t("runOne")}
          {label.key === "many" && t("runMany", { count: label.count })}
        </Button>
      </div>
    </div>
  );
}
