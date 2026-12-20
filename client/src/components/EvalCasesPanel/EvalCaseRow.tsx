/* EvalCaseRow — one case of an agent or a skill: outcome icon (with its word for screen readers), mono name,
   "expected ≥ 1 finding at file:lines, got N" / "never run", the severity · category tag and the
   Run / Edit / Delete icon buttons. A pending Run case of this case shows as running. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { CASE_STATUS_TONE } from "@/components/EvalCaseRunBanner/constants";
import { expectedValues } from "@/lib/evalFormat";
import { evalErrorText } from "@/lib/evalErrors";
import type { EvalCaseRunState } from "@/lib/hooks/useEvalCaseRunStates";
import { s } from "./styles";

type EvalCaseRowProps = {
  evalCase: EvalCaseSummary;
  /** Latest Run case of this case in this session, if any. */
  run: EvalCaseRunState | undefined;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

export function EvalCaseRow({ evalCase, run, onRun, onEdit, onDelete }: EvalCaseRowProps) {
  const t = useTranslations("eval");
  const { expectation: e, last_result: r, name } = evalCase;
  const running = run?.status === "pending";
  const tone = r ? CASE_STATUS_TONE[r.status] : null;
  const StatusIcon = running ? Icon.RefreshCw : tone ? Icon[tone.icon] : Icon.Dot;
  const statusText = running
    ? t("cases.status.running")
    : r
      ? t(`common.outcome.${r.status}`)
      : t("common.outcome.neverRun");
  const subtitle = running
    ? t("banner.running")
    : !r
      ? t("common.outcome.neverRun")
      : r.status === "errored" && r.error
        ? t(`common.errorReason.${r.error}`)
        : t(`common.expected.${e.type}`, expectedValues(e, r.matches));
  const tag = [e.severity, e.category].filter(Boolean).join(" · ");
  const runError = run?.status === "error" ? evalErrorText(run.error) : null;

  return (
    <li style={s.row}>
      <span
        style={{ ...s.status, color: running ? "var(--accent)" : (tone?.color ?? "var(--text-muted)") }}
        title={statusText}
      >
        <StatusIcon aria-hidden="true" size={16} style={running ? s.spin : undefined} />
        <span className="dd-sr-only">{statusText}</span>
      </span>
      <div style={s.main}>
        <div className="mono" style={s.name}>
          {name}
        </div>
        <div style={s.expects}>{subtitle}</div>
        {runError && (
          <p role="alert" style={s.rowError}>
            {t("cases.runFailed", {
              reason: t(`errors.${runError.key}`, { field: runError.field, message: runError.message }),
            })}
          </p>
        )}
      </div>
      {tag && <Badge mono>{tag}</Badge>}
      <div style={s.actions}>
        <Button
          kind="tertiary"
          size="sm"
          icon="Play"
          aria-label={t("cases.runCase", { name })}
          title={t("cases.runCase", { name })}
          disabled={running}
          onClick={onRun}
        />
        <Button
          kind="tertiary"
          size="sm"
          icon="Edit"
          aria-label={t("cases.edit", { name })}
          title={t("cases.edit", { name })}
          onClick={onEdit}
        />
        <Button
          kind="tertiary"
          size="sm"
          icon="Trash"
          aria-label={t("cases.delete", { name })}
          title={t("cases.delete", { name })}
          onClick={onDelete}
        />
      </div>
    </li>
  );
}
