"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon, CircularScore } from "@devdigest/ui";
import type { FindingRecord, RunSummary } from "@devdigest/shared";
import { useFormatTimestamp } from "@/lib/hooks/useFormatTimestamp";
import { RunCostBadge } from "../../../_components/RunCostBadge/RunCostBadge";
import { RunFindingsPopover } from "./_components/RunFindingsPopover/RunFindingsPopover";
import { OUTCOME } from "./constants";
import { outcomeOf } from "./helpers";
import { s } from "./styles";

/** An agent run in the PR timeline: its outcome, score, findings, cost, and the trace/delete actions. */
export function RunRow({
  run: r,
  findings,
  onOpenTrace,
  onGoToReview,
  onDelete,
}: {
  run: RunSummary;
  /** The run's findings from the loaded reviews; when a settled run has some, the row shows
   *  severity icons + a findings popover instead of the plain "N finding(s)" text. */
  findings: FindingRecord[];
  onOpenTrace: (runId: string) => void;
  onGoToReview?: (runId: string) => void;
  onDelete?: (runId: string) => void;
}) {
  const t = useTranslations("prReview");
  const formatTimestamp = useFormatTimestamp();
  const outcome = outcomeOf(r);
  const o = OUTCOME[outcome];
  const settled = r.status === "done";
  return (
    <div style={s.runRow}>
      <Badge color={o.color} bg={o.bg} icon={o.icon}>
        {t(`runStatus.${outcome}`)}
      </Badge>
      {settled && r.score != null && <CircularScore score={r.score} size={30} stroke={3} />}
      <div style={s.runMain}>
        <div style={s.runTitle}>
          <button
            type="button"
            onClick={() => onGoToReview?.(r.run_id)}
            title={t("timeline.goToReview")}
            style={s.agentBtn(!!onGoToReview)}
          >
            {r.agent_name ?? t("reviewRun.agentFallback")}
          </button>{" "}
          <span className="mono" style={s.model}>
            {r.provider}/{r.model}
          </span>
        </div>
        {r.status === "failed" && r.error && (
          <div style={s.error} title={r.error}>
            {r.error}
          </div>
        )}
        {settled && findings.length > 0 && (
          <RunFindingsPopover
            findings={findings}
            onSelect={onGoToReview ? () => onGoToReview(r.run_id) : undefined}
          />
        )}
        {settled && findings.length === 0 && (
          <div style={s.counts}>
            {t("runStatus.findings", { count: r.findings_count ?? 0 })}
            {(r.blockers ?? 0) > 0 ? t("runStatus.blockers", { count: r.blockers ?? 0 }) : ""}
          </div>
        )}
      </div>
      <div style={s.runMeta}>
        {r.ran_at && <span>{formatTimestamp(r.ran_at, "time")}</span>}
        {settled && (
          <RunCostBadge
            costUsd={r.cost_usd}
            tokensIn={r.tokens_in}
            tokensOut={r.tokens_out}
            variant="detailed"
          />
        )}
      </div>
      <button
        type="button"
        title={t("timeline.openTrace")}
        aria-label={t("timeline.openTrace")}
        onClick={() => onOpenTrace(r.run_id)}
        style={s.traceBtn}
      >
        <Icon.FileText size={13} />
      </button>
      {onDelete && r.status !== "running" && (
        <button
          type="button"
          aria-label={t("timeline.deleteRun")}
          title={t("timeline.deleteRun")}
          onClick={() => onDelete(r.run_id)}
          style={s.deleteBtn}
        >
          <Icon.Trash size={13} />
        </button>
      )}
    </div>
  );
}
