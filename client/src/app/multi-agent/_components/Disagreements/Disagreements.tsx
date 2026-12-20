/* Disagreements — "Where agents disagree": each finding group as file:line + title and one take per agent
   of the run (its severity and own title, "did not flag", or "no result" for a failed or cancelled agent).
   "Show only conflicts" hides the groups where every finished agent flagged with one severity. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV, Toggle, type Severity } from "@devdigest/ui";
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
        <Icon.Activity aria-hidden="true" size={14} style={styles.sectionIcon} />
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
                <Icon.Code aria-hidden="true" size={13} style={styles.sectionIcon} />
                <span className="mono" style={styles.location}>
                  {lineRange(g.file, g.line, g.end_line)}
                </span>
                <span style={styles.groupTitle}>{g.title}</span>
              </div>
              <ul style={styles.takes(g.takes.length)}>
                {g.takes.map((take) => {
                  const flagged = take.verdict !== "ignored" && take.verdict !== "no_result";
                  return (
                    <li key={take.agent_id} style={styles.take}>
                      <div
                        style={styles.agent(
                          agentColor(take.agent_id, agentOrder, columnAgentIds.indexOf(take.agent_id)),
                        )}
                      >
                        {take.persona}
                      </div>
                      <div style={styles.verdictRow}>
                        <span
                          aria-hidden="true"
                          style={styles.dot(flagged ? (SEV[take.verdict as Severity]?.c ?? "var(--warn)") : "var(--text-muted)")}
                        />
                        <span style={styles.verdict(flagged)}>
                          {take.verdict === "ignored"
                            ? t("didNotFlag")
                            : take.verdict === "no_result"
                              ? t("noResult")
                              : take.verdict}
                        </span>
                      </div>
                      {flagged && take.note && <div style={styles.ownTitle}>{take.note}</div>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
