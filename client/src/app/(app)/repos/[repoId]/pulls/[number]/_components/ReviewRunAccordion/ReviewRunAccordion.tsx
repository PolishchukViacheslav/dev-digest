/* ReviewRunAccordion — one collapsible review RUN (a single agent's pass over
   the PR). Header shows agent + verdict + counts + score + when it ran; the
   body holds that run's VerdictBanner summary and its own FindingsPanel. A PR
   can have many runs (different agents / re-runs over time) — each is separate
   and collapsible so older runs don't bury the latest. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { useDeleteReview } from "@/lib/hooks/useDeleteReview";
import { useFormatTimestamp } from "@/lib/hooks/useFormatTimestamp";
import { VERDICT_META } from "../../constants";
import { FindingsPanel } from "../FindingsPanel/FindingsPanel";
import { VerdictBanner } from "../VerdictBanner/VerdictBanner";
import { s } from "./styles";

export function ReviewRunAccordion({
  review,
  prId,
  defaultOpen = false,
  target = null,
}: {
  review: ReviewRecord;
  prId: string;
  defaultOpen?: boolean;
  /** The run the Timeline navigated to (clicking an agent name there): when `runId` matches
   *  review.run_id, the accordion opens and scrolls into view. Each click makes a new object
   *  (`n` counts them), so clicking the same run again scrolls to it again. */
  target?: { runId: string; n: number } | null;
}) {
  const t = useTranslations("prReview");
  const formatTimestamp = useFormatTimestamp();
  const [open, setOpen] = React.useState(defaultOpen);
  const bodyId = React.useId();
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (target && review.run_id === target.runId) {
      setOpen(true);
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [target, review.run_id]);
  const del = useDeleteReview();
  const findings = review.findings;
  const blockers = findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;

  return (
    <div ref={rootRef} id={review.run_id ? `review-run-${review.run_id}` : undefined} style={s.root}>
      {/* The summary button is stretched over the header row (.dd-stretch), so a click anywhere
          on it toggles the run; the delete button sits above it, next to (not inside) the toggle. */}
      <div style={s.header}>
        <button
          type="button"
          className="dd-stretch"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          style={s.toggle}
        >
          <Icon.Cpu aria-hidden="true" size={15} style={s.mutedIcon} />
          <span style={s.agentName}>{review.agent_name ?? t("reviewRun.agentFallback")}</span>
          {review.verdict && (
            <Badge color={VERDICT_META[review.verdict].c} bg="transparent">
              {/* Lowercase on purpose ("request changes"): e2e flow 04 waits for this text. */}
              {review.verdict.replace("_", " ")}
            </Badge>
          )}
          {/* "2 findings" is an e2e anchor (flow 04). */}
          <span style={s.counts}>
            {t("reviewRun.findings", { count: findings.length })}
            {blockers > 0 ? t("reviewRun.blockers", { count: blockers }) : ""}
          </span>
        </button>
        <span style={s.spacer} />
        {review.score != null && (
          <Badge mono color="var(--text-secondary)">
            {review.score}
          </Badge>
        )}
        <span className="mono" style={s.when}>
          {formatTimestamp(review.created_at)}
        </span>
        <button
          type="button"
          onClick={() => {
            if (
              window.confirm(
                t("reviewRun.deleteConfirm", { agent: review.agent_name ?? t("reviewRun.agentFallback") }),
              )
            ) {
              del.mutate({ prId, reviewId: review.id });
            }
          }}
          disabled={del.isPending}
          title={t("reviewRun.delete")}
          aria-label={t("reviewRun.delete")}
          style={s.deleteBtn(del.isPending)}
        >
          <Icon.Trash size={14} style={del.isPending ? s.spin : undefined} />
        </button>
        <Icon.ChevronDown aria-hidden="true" size={16} style={s.chevron(open)} />
      </div>

      {open && (
        <div id={bodyId} style={s.body}>
          {review.verdict && (
            <div style={s.banner}>
              <VerdictBanner
                verdict={review.verdict}
                summary={review.summary}
                score={review.score}
                findingsCount={findings.length}
                blockers={blockers}
                agentName={review.agent_name}
              />
            </div>
          )}
          <FindingsPanel findings={findings} prId={prId} />
        </div>
      )}
    </div>
  );
}
