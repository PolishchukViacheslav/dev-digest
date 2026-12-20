/* ColumnsView — one column per agent side by side: colour, name, status, "{s}s · ${c}", score ring, the
   findings as compact cards and a footer with "View trace" and the finding count. Finding text is model
   output, shown as plain text. */
"use client";

import { useTranslations } from "next-intl";
import { CircularScore, Button, Icon, SEV, type Severity } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { agentColor, durationAndCost, lineRange } from "../../helpers";
import { AgentStatus } from "../AgentStatus/AgentStatus";
import { RING_SIZE, RING_STROKE } from "./constants";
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
            <span aria-hidden="true" style={s.iconTile(color)}>
              <Icon.Cpu size={16} />
            </span>
            <div style={s.nameBlock}>
              <div style={s.name} title={c.agent_name}>
                {c.agent_name}
              </div>
              <div className="mono tnum" style={s.metrics}>
                {durationAndCost(c)}
              </div>
            </div>
          </div>
          <div style={s.statusRow}>
            <AgentStatus status={c.status} />
          </div>
        </div>
        {c.score != null ? (
          <CircularScore score={c.score} size={RING_SIZE} stroke={RING_STROKE} />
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
              <MiniFinding key={f.id} severity={f.severity as Severity} title={f.title} location={lineRange(f.file, f.start_line)} />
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

/** One finding as a compact card: a 2px left border and an icon in the severity colour, then title and file:line. */
function MiniFinding({ severity, title, location }: { severity: Severity; title: string; location: string }) {
  const sev = SEV[severity] ?? SEV.INFO;
  const SeverityIcon = Icon[sev.icon];
  return (
    <li style={s.mini(sev.c)}>
      <div style={s.miniHead}>
        <SeverityIcon aria-hidden="true" size={12} style={{ color: sev.c, flexShrink: 0 }} />
        <span className="dd-sr-only">{sev.label}</span>
        <span style={s.miniTitle}>{title}</span>
      </div>
      <div className="mono" style={s.miniLocation}>
        {location}
      </div>
    </li>
  );
}
