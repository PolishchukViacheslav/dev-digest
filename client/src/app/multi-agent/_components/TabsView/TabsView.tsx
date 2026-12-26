/* TabsView — one tab per agent (score and status) with a detail header (score ring, review summary, "View
   trace", "{s}s · ${c}") and that agent's findings as full FindingCards. The cards act on the same finding
   records as the PR page, so Accept / Dismiss here shows up there. Summary and findings are model output,
   shown as plain text or through the card's markdown renderer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Icon, MonoLink } from "@devdigest/ui";
import type { AgentColumn, FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/FindingCard/FindingCard";
import { useFindingAction } from "@/lib/hooks/reviews";
import { agentColor, durationAndCost } from "../../helpers";
import { AgentStatus } from "../AgentStatus/AgentStatus";
import { DETAIL_RING_SIZE } from "./constants";
import { s } from "./styles";

export interface TabsViewProps {
  columns: AgentColumn[];
  agentOrder: readonly string[];
  /** The persisted findings of each agent run (run id → findings). */
  findingsByRun: ReadonlyMap<string, FindingRecord[]>;
  prId: string;
  prNumber: number | null | undefined;
  repoFullName: string;
  onTrace: (runId: string) => void;
}

export function TabsView({
  columns,
  agentOrder,
  findingsByRun,
  prId,
  prNumber,
  repoFullName,
  onTrace,
}: TabsViewProps) {
  const t = useTranslations("runs");
  const action = useFindingAction();
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(null);
  const baseId = React.useId();

  // The picked tab, or the first one while nothing is picked (or the picked run is not in this result).
  const index = Math.max(
    0,
    columns.findIndex((c) => c.run_id === selectedRunId),
  );
  const current = columns[index];
  if (!current) return null;
  const color = agentColor(current.agent_id, agentOrder, index);
  const findings = findingsByRun.get(current.run_id) ?? [];

  return (
    <div>
      <div role="tablist" aria-label={t("tabs.listLabel")} style={s.tabList}>
        {columns.map((c, i) => {
          const selected = i === index;
          return (
            <button
              key={c.run_id}
              type="button"
              role="tab"
              id={`${baseId}-tab-${c.run_id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              style={s.tab(selected, agentColor(c.agent_id, agentOrder, i))}
              onClick={() => setSelectedRunId(c.run_id)}
            >
              <Icon.Cpu
                aria-hidden="true"
                size={14}
                style={{ color: agentColor(c.agent_id, agentOrder, i) }}
              />
              {c.agent_name}
              <span className="tnum" style={s.tabScore(c.score)}>
                {c.score ?? "—"}
              </span>
              <AgentStatus status={c.status} />
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${current.run_id}`}
        style={s.panel}
      >
        <div style={s.detail(color)}>
          {current.score != null ? (
            <CircularScore score={current.score} size={DETAIL_RING_SIZE} />
          ) : (
            <div aria-hidden="true" style={s.noScore}>
              —
            </div>
          )}
          <div style={s.detailMain}>
            <div style={s.detailTitle}>
              <h2 style={{ ...s.detailName, color }}>{current.agent_name}</h2>
              <AgentStatus status={current.status} />
              <span className="tnum" style={s.metrics}>
                {durationAndCost(current)}
              </span>
            </div>
            {current.status === "failed" || current.status === "cancelled" ? (
              current.error && <p style={s.error}>{current.error}</p>
            ) : (
              <p style={s.summary}>{current.summary || t("tabs.noSummary")}</p>
            )}
          </div>
          <MonoLink onClick={() => onTrace(current.run_id)}>{t("viewTrace")}</MonoLink>
        </div>

        {findings.length > 0 ? (
          <div style={s.list}>
            {findings.map((f) => (
              <FindingCard
                key={f.id}
                f={f}
                pending={action.isPending}
                prId={prId}
                prNumber={prNumber}
                repoFullName={repoFullName}
                onAction={(act) => action.mutate({ findingId: f.id, action: act, prId })}
              />
            ))}
          </div>
        ) : (
          <p style={s.note}>{current.status === "running" ? t("column.running") : t("finding.empty")}</p>
        )}
      </div>
    </div>
  );
}
