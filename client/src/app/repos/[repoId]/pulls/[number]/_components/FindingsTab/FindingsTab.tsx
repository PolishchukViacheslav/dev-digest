"use client";

import React, { useCallback } from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Button, SectionLabel, EmptyState } from "@devdigest/ui";
import { RunStatus } from "../RunStatus";
import { RunHistory } from "../RunHistory/RunHistory";
import { ReviewRunAccordion } from "../ReviewRunAccordion";
import { runAnnouncement } from "./helpers";
import { s } from "./styles";
import type { FindingRecord, ReviewRecord, RunSummary, PrCommit } from "@devdigest/shared";
import type { UseMutationResult } from "@tanstack/react-query";

interface FindingsTabProps {
  prId: string | null;
  liveRunIds: string[];
  reviewRunning: boolean;
  lethalTrifecta: FindingRecord[];
  runs: ReviewRecord[];
  prRuns: RunSummary[] | undefined;
  prCommits: PrCommit[];
  cancelMutation: UseMutationResult<any, any, string, any>;
  /** owner/repo + head sha — used to deep-link a finding's file:line to GitHub. */
  repoFullName?: string | null;
  headSha?: string | null;
  onOpenTrace: (id: string) => void;
  onDelete: (id: string) => void;
  onRunDone: () => void;
}

export function FindingsTab({
  prId,
  liveRunIds,
  reviewRunning,
  lethalTrifecta,
  runs,
  prRuns,
  prCommits,
  cancelMutation,
  repoFullName,
  headSha,
  onOpenTrace,
  onDelete,
  onRunDone,
}: FindingsTabProps) {
  const t = useTranslations("prReview");

  // Runs that were live while this tab was open. Once none is live, the status line below says
  // how they ended. A new batch (after a quiet period) replaces the old one.
  const [watchedRunIds, setWatchedRunIds] = React.useState<string[]>(liveRunIds);
  const liveKey = liveRunIds.join(",");
  const [prevLiveKey, setPrevLiveKey] = React.useState(liveKey);
  if (liveKey !== prevLiveKey) {
    setPrevLiveKey(liveKey);
    if (liveRunIds.length > 0) {
      setWatchedRunIds((cur) => (prevLiveKey === "" ? liveRunIds : Array.from(new Set([...cur, ...liveRunIds]))));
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

  const handleCancelAll = useCallback(() => {
    liveRunIds.forEach((id) => {
      cancelMutation.mutate(id);
    });
  }, [liveRunIds, cancelMutation]);

  const handleOpenFirstTrace = useCallback(() => {
    if (liveRunIds[0]) onOpenTrace(liveRunIds[0]);
  }, [liveRunIds, onOpenTrace]);

  const handleOpenTrace = useCallback(
    (id: string) => {
      onOpenTrace(id);
    },
    [onOpenTrace],
  );

  const handleDelete = useCallback(
    (id: string) => {
      onDelete(id);
    },
    [onDelete],
  );

  // Timeline → Review-runs navigation: clicking an agent name in the timeline
  // opens + scrolls to that run's accordion below. The nonce re-triggers the
  // scroll even when the same run is clicked twice.
  const [target, setTarget] = React.useState<{ runId: string; n: number } | null>(null);
  const handleGoToReview = useCallback((runId: string) => {
    setTarget((p) => ({ runId, n: (p?.n ?? 0) + 1 }));
  }, []);

  // Timeline severity icons + popover reuse the findings already loaded for the
  // accordions below (joined on run_id) — no extra request.
  const findingsByRun = React.useMemo(() => {
    const map: Record<string, FindingRecord[]> = {};
    for (const review of runs) if (review.run_id) map[review.run_id] = review.findings;
    return map;
  }, [runs]);

  // run id → multi-agent run id (only runs that belong to one): drives the "Multi-agent run" links.
  const multiRunByRun = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const run of prRuns ?? []) if (run.multi_run_id) map[run.run_id] = run.multi_run_id;
    return map;
  }, [prRuns]);
  const liveMultiRunId = liveRunIds.map((id) => multiRunByRun[id]).find((id) => id != null) ?? null;

  return (
    <section>
      {/* Screen readers hear when a review starts and how it ended, not every log line. Always
          rendered, so a change of text is announced. */}
      <p role="status" className="dd-sr-only">
        {announcementText}
      </p>

      {liveRunIds.length > 0 && (
        <div style={s.liveRunSection}>
          <SectionLabel
            icon="Sparkles"
            right={
              <div style={s.cancelActions}>
                <Button
                  kind="danger"
                  size="sm"
                  icon="X"
                  loading={cancelMutation.isPending}
                  onClick={handleCancelAll}
                >
                  Cancel
                </Button>
                <Button kind="ghost" size="sm" icon="FileText" onClick={handleOpenFirstTrace}>
                  Open run trace
                </Button>
              </div>
            }
          >
            Live review
          </SectionLabel>
          <RunStatus runIds={liveRunIds} onDone={onRunDone} multiRunId={liveMultiRunId} />
        </div>
      )}

      {reviewRunning && (
        <div style={s.reviewInProgress}>
          <Icon.RefreshCw size={16} style={{ color: "var(--accent)", animation: "ddspin 1s linear infinite" }} />
          <span style={s.reviewInProgressText}>Review in progress…</span>
          <span style={s.reviewInProgressSub}>
            the agent is analyzing the diff — this can take a while on large PRs.
          </span>
        </div>
      )}

      {lethalTrifecta.length > 0 && (
        <div style={s.lethalTrifecta}>
          <Icon.Shield size={16} style={{ color: "var(--crit)" }} />
          <span style={s.lethalTrifectaTitle}>Lethal Trifecta detected</span>
          <Badge color="var(--crit)" bg="transparent">
            {lethalTrifecta.length} finding(s)
          </Badge>
        </div>
      )}

      {((prRuns && prRuns.length > 0) || prCommits.length > 0) && (
        <div style={s.timelineSection}>
          <SectionLabel
            icon="Activity"
            right={<span style={{ fontSize: 12, color: "var(--text-muted)" }}>runs &amp; commits · newest first</span>}
          >
            Timeline
          </SectionLabel>
          <RunHistory
            runs={prRuns ?? []}
            commits={prCommits}
            onOpenTrace={handleOpenTrace}
            onGoToReview={handleGoToReview}
            onDelete={handleDelete}
            findingsByRun={findingsByRun}
          />
        </div>
      )}

      <SectionLabel
        icon="AlertOctagon"
        right={<span style={{ fontSize: 12, color: "var(--text-muted)" }}>grouped by run · newest first</span>}
      >
        Review runs
      </SectionLabel>
      {runs.length === 0 ? (
        reviewRunning || liveRunIds.length > 0 ? null : (
          <EmptyState
            icon="Sparkles"
            title="No findings yet"
            body="Run a review to generate findings. Use Run Review ▾ above (run all enabled agents or a specific one)."
          />
        )
      ) : (
        prId &&
        runs.map((review, i) => (
          <ReviewRunAccordion
            key={review.id}
            review={review}
            prId={prId}
            defaultOpen={i === 0}
            repoFullName={repoFullName}
            headSha={headSha}
            targetRunId={target?.runId ?? null}
            targetNonce={target?.n ?? 0}
            multiRunId={review.run_id ? (multiRunByRun[review.run_id] ?? null) : null}
          />
        ))
      )}
    </section>
  );
}
