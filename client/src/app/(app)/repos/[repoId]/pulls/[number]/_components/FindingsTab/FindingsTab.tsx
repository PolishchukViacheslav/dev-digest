/* FindingsTab — the PR's Agent runs tab: the live review (status, cancel), the timeline of runs and
   commits, and one accordion per review run with its findings. It loads its own data (reviews, run
   history, active runs); the PR detail view uses the same cached queries, so nothing is fetched twice. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Button, SectionLabel, EmptyState } from "@devdigest/ui";
import type { FindingRecord, PrCommit } from "@devdigest/shared";
import { useCancelRun } from "@/lib/hooks/useCancelRun";
import { useDeleteRun } from "@/lib/hooks/useDeleteRun";
import { useGetPrActiveRuns } from "@/lib/hooks/useGetPrActiveRuns";
import { useGetPrReviews } from "@/lib/hooks/useGetPrReviews";
import { useGetPrRuns } from "@/lib/hooks/useGetPrRuns";
import { useInvalidatePrActivity } from "@/lib/hooks/useInvalidatePrActivity";
import { RunStatus } from "../RunStatus/RunStatus";
import { RunHistory } from "../RunHistory/RunHistory";
import { ReviewRunAccordion } from "../ReviewRunAccordion/ReviewRunAccordion";
import { runAnnouncement } from "./helpers";
import { s } from "./styles";

interface FindingsTabProps {
  prId: string;
  prCommits: PrCommit[];
  onOpenTrace: (runId: string) => void;
}

export function FindingsTab({ prId, prCommits, onOpenTrace }: FindingsTabProps) {
  const t = useTranslations("prReview");
  const { data: reviews } = useGetPrReviews(prId);
  const { data: prRuns } = useGetPrRuns(prId);
  const { data: activeRuns } = useGetPrActiveRuns(prId);
  const cancel = useCancelRun();
  const deleteRun = useDeleteRun();
  // When a run settles (done OR failed) refresh the active runs, the run history, the
  // findings and the intent, so a just-finished run shows up without a page reload.
  const onRunDone = useInvalidatePrActivity(prId);

  // Reviews come newest-first; each is its own run (grouped into accordions).
  const runs = reviews ?? [];
  const liveRunIds = (activeRuns ?? []).map((r) => r.run_id);
  const lethalTrifecta = runs.flatMap((r) => r.findings).filter((f) => f.kind === "lethal_trifecta");

  // Runs that were live while this tab was open. Once none is live, the status line below says
  // how they ended. A new batch (after a quiet period) replaces the old one.
  const [watchedRunIds, setWatchedRunIds] = React.useState<string[]>(liveRunIds);
  const liveKey = liveRunIds.join(",");
  const [prevLiveKey, setPrevLiveKey] = React.useState(liveKey);
  if (liveKey !== prevLiveKey) {
    setPrevLiveKey(liveKey);
    if (liveRunIds.length > 0) {
      setWatchedRunIds((cur) =>
        prevLiveKey === "" ? liveRunIds : Array.from(new Set([...cur, ...liveRunIds])),
      );
    }
  }
  const announcement = runAnnouncement(liveRunIds, watchedRunIds, prRuns);
  let announcementText = "";
  if (announcement?.kind === "running") {
    announcementText = t("runStatus.announce.running", { count: announcement.agents });
  } else if (announcement?.kind === "finished") {
    announcementText = t("runStatus.announce.finished", { count: announcement.findings });
  } else if (announcement) {
    announcementText = t(`runStatus.announce.${announcement.kind}`);
  }

  const cancelAll = () => {
    for (const runId of liveRunIds) cancel.mutate({ prId, runId });
  };
  const deleteRunAfterConfirm = (runId: string) => {
    if (window.confirm(t("timeline.deleteRunConfirm"))) deleteRun.mutate({ prId, runId });
  };

  // Timeline → Review-runs navigation: clicking an agent name in the timeline
  // opens + scrolls to that run's accordion below. The nonce re-triggers the
  // scroll even when the same run is clicked twice.
  const [target, setTarget] = React.useState<{ runId: string; n: number } | null>(null);
  const goToReview = React.useCallback((runId: string) => {
    setTarget((p) => ({ runId, n: (p?.n ?? 0) + 1 }));
  }, []);

  // Timeline severity icons + popover reuse the findings already loaded for the
  // accordions below (joined on run_id) — no extra request.
  const findingsByRun = React.useMemo(() => {
    const map: Record<string, FindingRecord[]> = {};
    for (const review of reviews ?? []) if (review.run_id) map[review.run_id] = review.findings;
    return map;
  }, [reviews]);

  return (
    <section>
      {/* Screen readers hear when a review starts and how it ended, not every log line. Always
          rendered, so a change of text is announced. */}
      <p role="status" className="dd-sr-only">
        {announcementText}
      </p>

      {liveRunIds.length > 0 && (
        <>
          <div style={s.liveRunSection}>
            <SectionLabel
              icon="Sparkles"
              right={
                <div style={s.cancelActions}>
                  <Button kind="danger" size="sm" icon="X" loading={cancel.isPending} onClick={cancelAll}>
                    {t("liveReview.cancel")}
                  </Button>
                  <Button
                    kind="ghost"
                    size="sm"
                    icon="FileText"
                    onClick={() => liveRunIds[0] && onOpenTrace(liveRunIds[0])}
                  >
                    {t("liveReview.openTrace")}
                  </Button>
                </div>
              }
            >
              {t("liveReview.title")}
            </SectionLabel>
            <RunStatus runIds={liveRunIds} onDone={onRunDone} />
          </div>

          <div style={s.reviewInProgress}>
            <Icon.RefreshCw size={16} style={s.spinner} />
            <span style={s.reviewInProgressText}>{t("liveReview.inProgress")}</span>
            <span style={s.reviewInProgressSub}>{t("liveReview.inProgressHint")}</span>
          </div>
        </>
      )}

      {lethalTrifecta.length > 0 && (
        <div style={s.lethalTrifecta}>
          <Icon.Shield size={16} style={s.trifectaIcon} />
          <span style={s.lethalTrifectaTitle}>{t("trifecta.detected")}</span>
          <Badge color="var(--crit)" bg="transparent">
            {t("trifecta.findingsCount", { count: lethalTrifecta.length })}
          </Badge>
        </div>
      )}

      {((prRuns && prRuns.length > 0) || prCommits.length > 0) && (
        <div style={s.timelineSection}>
          <SectionLabel icon="Activity" right={<span style={s.sectionHint}>{t("timeline.hint")}</span>}>
            {t("timeline.title")}
          </SectionLabel>
          <RunHistory
            runs={prRuns ?? []}
            commits={prCommits}
            onOpenTrace={onOpenTrace}
            onGoToReview={goToReview}
            onDelete={deleteRunAfterConfirm}
            findingsByRun={findingsByRun}
          />
        </div>
      )}

      <SectionLabel icon="AlertOctagon" right={<span style={s.sectionHint}>{t("reviewRuns.hint")}</span>}>
        {t("reviewRuns.title")}
      </SectionLabel>
      {/* While a review runs, its results are on the way: no "no findings" message. */}
      {runs.length === 0 && liveRunIds.length === 0 && (
        <EmptyState icon="Sparkles" title={t("reviewRuns.emptyTitle")} body={t("reviewRuns.emptyBody")} />
      )}
      {runs.map((review, i) => (
        <ReviewRunAccordion
          key={review.id}
          review={review}
          prId={prId}
          // The newest run starts open (e2e flow 04 relies on it).
          defaultOpen={i === 0}
          targetRunId={target?.runId ?? null}
          targetNonce={target?.n ?? 0}
        />
      ))}
    </section>
  );
}
