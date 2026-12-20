/* ColumnsView — one column per agent side by side: colour, name, status, "{s}s · ${c}", score ring, the
   findings as compact cards and a footer with "View trace" and the finding count. Finding text is model
   output, shown as plain text. */
"use client";

import { useTranslations } from "next-intl";
import { CircularScore, Button, Icon, SeverityBadge, type Severity } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { agentColor, durationAndCost, lineRange } from "../../helpers";
import { AgentStatus } from "../AgentStatus/AgentStatus";
import { s } from "./styles";

export interface ColumnsViewProps {
  columns: AgentColumn[];
  /** Agent ids in creation order: an agent's colour follows its position. */
  agentOrder: readonly string[];
  /** "View trace" on a column: opens the run's trace drawer. */
  onTrace: (runId: string) => void;
}

export function ColumnsView({ columns, agentOrder, onTrace }: ColumnsViewProps) {
  return (
    <div style={s.scroller}>
      <div style={s.grid(columns.length)}>
        {columns.map((column, i) => (
          <Column
            key={column.run_id}
            column={column}
            color={agentColor(column.agent_id, agentOrder, i)}
            onTrace={onTrace}
          />
        ))}
      </div>
    </div>
  );
}

function Column({
  column: c,
  color,
  onTrace,
}: {
  column: AgentColumn;
  color: string;
  onTrace: (runId: string) => void;
}) {
  const t = useTranslations("runs");
  return (
    <section aria-label={c.agent_name} style={s.column(color)}>
      <header style={s.header}>
        <div style={s.headerMain}>
          <div style={s.nameRow}>
            <Icon.Cpu aria-hidden="true" size={15} style={{ color, flexShrink: 0 }} />
            <span style={s.name} title={c.agent_name}>
              {c.agent_name}
            </span>
          </div>
          <div style={s.statusRow}>
            <AgentStatus status={c.status} />
            <span className="tnum" style={s.metrics}>
              {durationAndCost(c)}
            </span>
          </div>
        </div>
        {c.score != null ? (
          <CircularScore score={c.score} size={44} />
        ) : (
          <div aria-hidden="true" style={s.noScore}>
            —
          </div>
        )}
      </header>

      <div style={s.body}>
        {c.status === "running" && <p style={s.note}>{t("column.running")}</p>}
        {(c.status === "failed" || c.status === "cancelled") && (
          <p style={s.error}>{c.error ?? t(`column.status.${c.status}`)}</p>
        )}
        {c.findings.length > 0 ? (
          <ul style={s.list}>
            {c.findings.map((f) => (
              <li key={f.id} style={s.mini}>
                <SeverityBadge severity={f.severity as Severity} compact />
                <div style={s.miniTitle}>{f.title}</div>
                <div className="mono" style={s.miniLocation}>
                  {lineRange(f.file, f.start_line)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          c.status === "done" && <p style={s.note}>{t("column.noFindings")}</p>
        )}
      </div>

      <footer style={s.footer}>
        <Button kind="tertiary" size="sm" icon="Eye" onClick={() => onTrace(c.run_id)}>
          {t("viewTrace")}
        </Button>
        <span className="tnum" style={s.count}>
          {t("column.findingsCount", { count: c.findings.length })}
        </span>
      </footer>
    </section>
  );
}
