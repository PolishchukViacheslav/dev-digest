/* Disagreements — "Where agents disagree": each finding group as file:line + title and one take per agent
   of the run (its severity and own title, "did not flag", or "no result" for a failed or cancelled agent).
   "Show only conflicts" hides the groups where every finished agent flagged with one severity. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SeverityBadge, Toggle, type Severity } from "@devdigest/ui";
import type { Conflict } from "@devdigest/shared";
import { agentColor, lineRange } from "../../helpers";
import { s as styles } from "./styles";

export interface DisagreementsProps {
  conflicts: Conflict[];
  agentOrder: readonly string[];
  /** Agent ids of the run's columns, in column order (colour fallback when an agent left the list). */
  columnAgentIds: readonly string[];
}

export function Disagreements({ conflicts, agentOrder, columnAgentIds }: DisagreementsProps) {
  const t = useTranslations("runs.conflicts");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const labelId = React.useId();
  const shown = onlyConflicts ? conflicts.filter((c) => c.divergent) : conflicts;

  return (
    <section aria-labelledby={`${labelId}-title`} style={styles.root}>
      <div style={styles.header}>
        <h2 id={`${labelId}-title`} style={styles.title}>
          {t("title")}
        </h2>
        <div style={styles.toggle}>
          <span id={labelId}>{t("onlyConflicts")}</span>
          <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={16} aria-labelledby={labelId} />
        </div>
      </div>

      {shown.length === 0 ? (
        <p style={styles.empty}>{t("empty")}</p>
      ) : (
        <ul style={styles.list}>
          {shown.map((g) => (
            <li key={g.takes.flatMap((x) => x.finding_ids)[0] ?? `${g.file}:${g.line}`} style={styles.group}>
              <div style={styles.groupHeader}>
                <span className="mono" style={styles.location}>
                  {lineRange(g.file, g.line, g.end_line)}
                </span>
                <span style={styles.groupTitle}>{g.title}</span>
              </div>
              <ul style={styles.takes}>
                {g.takes.map((take) => (
                  <li key={take.agent_id} style={styles.take}>
                    <span
                      style={styles.agent(
                        agentColor(take.agent_id, agentOrder, columnAgentIds.indexOf(take.agent_id)),
                      )}
                    >
                      {take.persona}
                    </span>
                    {take.verdict === "ignored" ? (
                      <span style={styles.silent}>{t("didNotFlag")}</span>
                    ) : take.verdict === "no_result" ? (
                      <span style={styles.silent}>{t("noResult")}</span>
                    ) : (
                      <>
                        <SeverityBadge severity={take.verdict as Severity} compact />
                        <span style={styles.ownTitle}>{take.note}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
