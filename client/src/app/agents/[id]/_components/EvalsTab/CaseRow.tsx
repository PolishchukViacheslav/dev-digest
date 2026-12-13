"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { OUTCOME_ICON } from "./constants";
import { s } from "./styles";

type CaseRowProps = { evalCase: EvalCaseSummary; onEdit: () => void; onDelete: () => void };

export function CaseRow({ evalCase, onEdit, onDelete }: CaseRowProps) {
  const t = useTranslations("eval");
  const { expectation: e, last_result: r } = evalCase;
  const lines = e.start_line === e.end_line ? `${e.start_line}` : `${e.start_line}-${e.end_line}`;
  const tag = [e.severity, e.category].filter(Boolean).join(" · ");
  const key = e.type === "must_find" ? "expectsMatch" : "expectsNoMatch";
  const expects = r
    ? t(`evalsTab.${key}`, { file: e.file, lines, count: r.matches })
    : t(`evalsTab.${key}NoResult`, { file: e.file, lines });
  const out = r ? OUTCOME_ICON[r.status] : null;
  const StatusIcon = out ? Icon[out.icon] : null;

  return (
    <li style={s.row}>
      <span style={{ ...s.status, color: out?.color ?? "var(--text-tertiary)" }}>
        {StatusIcon && <StatusIcon size={14} />}
        {r ? t(`common.outcome.${r.status}`) : t("common.outcome.neverRun")}
      </span>
      <div style={s.main}>
        <div style={s.name}>
          {evalCase.name}
          <Badge>{t(`common.expectationType.${e.type}`)}</Badge>
          {tag && <Badge mono>{tag}</Badge>}
        </div>
        <div style={s.expects} className="mono">
          {expects}
        </div>
      </div>
      <div style={s.actions}>
        <Button size="sm" onClick={onEdit}>
          {t("evalsTab.edit")}
        </Button>
        <Button size="sm" onClick={onDelete}>
          {t("evalsTab.delete")}
        </Button>
      </div>
    </li>
  );
}
