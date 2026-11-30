/* PR Detail — /repos/:repoId/pulls/:number. Resolves the PR number to the PR, then shows the header,
   one tab (Overview / Agent runs / Files changed) and the run trace drawer. The tab (?tab=) and the open
   trace (?trace=) live in the URL; switching them doesn't call the Next server. The Agent runs and
   Files changed tabs and the drawer load their code on first use (next/dynamic): only Overview shows
   on open. Each tab loads its own data. */
"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { RepoNotFound } from "@/components/RepoNotFound";
import { ApiError } from "@/lib/api";
import { githubPrUrl } from "@/lib/githubUrls";
import { useGetPrActiveRuns } from "@/lib/hooks/useGetPrActiveRuns";
import { useGetPrReviews } from "@/lib/hooks/useGetPrReviews";
import { useGetPullDetail } from "@/lib/hooks/useGetPullDetail";
import { useGetPulls } from "@/lib/hooks/useGetPulls";
import { useUpdateSearchParams } from "@/lib/hooks/useUpdateSearchParams";
import { useActiveRepo, useRepoNotFound } from "@/lib/repoContext";
import { routes, SEARCH_PARAM } from "@/lib/routes";
import type { PrTab } from "../constants";
import { toPrTab } from "../helpers";
import { s } from "../styles";
import { OverviewTab } from "./OverviewTab/OverviewTab";
import { PrDetailHeader } from "./PrDetailHeader/PrDetailHeader";
import { PrDetailSkeleton } from "./PrDetailSkeleton";

/** Placeholder while a lazily loaded tab's code arrives. */
const tabLoading = () => <Skeleton height={200} />;

const FindingsTab = dynamic(() => import("./FindingsTab/FindingsTab").then((m) => m.FindingsTab), {
  loading: tabLoading,
});
const DiffTab = dynamic(() => import("./DiffTab/DiffTab").then((m) => m.DiffTab), { loading: tabLoading });
// Opens only on a click or a ?trace= link; the server never renders it (the PR loads in the browser).
const RunTraceDrawer = dynamic(
  () => import("./RunTraceDrawer/RunTraceDrawer").then((m) => m.RunTraceDrawer),
  {
    ssr: false,
  },
);

export function PrDetailView({ repoId, prNumber }: { repoId: string; prNumber: number }) {
  const t = useTranslations("prReview");
  const search = useSearchParams();
  const updateSearch = useUpdateSearchParams();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  // The route is keyed by PR number, but every PR API is keyed by the row's
  // uuid — resolve number → uuid via the (cached) pulls list before fetching.
  const {
    data: pulls,
    isLoading: pullsLoading,
    error: pullsError,
    refetch: refetchPulls,
  } = useGetPulls(repoId);
  const prId = pulls?.find((p) => p.number === prNumber)?.id ?? null;
  const { data: pr, isLoading: detailLoading, isError, error, refetch } = useGetPullDetail(prId);
  const isLoading = pullsLoading || (prId != null && detailLoading);
  // Same cached queries as the Agent runs tab: for the tab's count, the drawer, and the refresh below.
  const { data: reviews, refetch: refetchReviews } = useGetPrReviews(prId);
  // Live run tracking is SERVER-SOURCED (agent_runs status='running'): survives
  // navigation AND reload, and self-clears via polling when runs finish.
  const { data: activeRuns } = useGetPrActiveRuns(prId);
  const liveRunIds = (activeRuns ?? []).map((r) => r.run_id);
  const reviewRunning = liveRunIds.length > 0;

  // A run can finish while another tab is open (the Agent runs tab refreshes everything only while
  // it is mounted), so refresh findings on every running → idle edge of the server-polled active
  // runs. Files changed then updates its counters, dots and line marks without a reload.
  // Plain deps instead of useEffectEvent: the React build Next 15.5 bundles for SSR has no
  // `useEffectEvent` named export (the page 500s). refetch is stable, so the effect still
  // only acts on the running → idle edge.
  const wasRunning = React.useRef(false);
  React.useEffect(() => {
    if (reviewRunning) {
      wasRunning.current = true;
    } else if (wasRunning.current) {
      wasRunning.current = false;
      if (!prId) return;
      void refetchReviews();
    }
  }, [reviewRunning, prId, refetchReviews]);

  const tab = toPrTab(search.get(SEARCH_PARAM.tab));
  const setTab = (next: PrTab) => updateSearch({ [SEARCH_PARAM.tab]: next });
  const traceRunId = search.get(SEARCH_PARAM.trace);
  // Opening a trace adds a history entry, so Back closes the drawer. Closing it from the drawer goes
  // back to the entry it came from when this page added it; otherwise (a shared ?trace= link) it
  // just drops the param.
  const pushedTrace = React.useRef<string | null>(null);
  const openTrace = (runId: string) => {
    pushedTrace.current = runId;
    updateSearch({ [SEARCH_PARAM.trace]: runId }, "push");
  };
  const closeTrace = () => {
    if (traceRunId != null && pushedTrace.current === traceRunId) {
      pushedTrace.current = null;
      window.history.back();
    } else {
      updateSearch({ [SEARCH_PARAM.trace]: null });
    }
  };

  const repoName = activeRepo?.full_name ?? repoId;
  usePageCrumb([
    { label: repoName, mono: true, href: routes.pulls(repoId) },
    { label: t("list.breadcrumb"), href: routes.pulls(repoId) },
    { label: `#${prNumber}`, mono: true },
  ]);

  // Stale/unknown :repoId → friendly empty state instead of a 404 error.
  if (repoNotFound) return <RepoNotFound />;

  if (isLoading) return <PrDetailSkeleton />;

  // The pulls list failed (e.g. the API is down): retry the list, not the PR.
  if (!pulls) {
    return (
      <ErrorState
        fullScreen
        title={t("list.errorTitle")}
        body={pullsError instanceof ApiError ? pullsError.message : undefined}
        onRetry={() => refetchPulls()}
      />
    );
  }

  // The list loaded but has no PR with this number: retrying won't help.
  if (prId == null) {
    return (
      <NotFoundState
        title={t("detail.notFoundTitle", { number: prNumber })}
        body={t("detail.notFoundBody")}
        backHref={routes.pulls(repoId)}
        backLabel={t("detail.backToList")}
      />
    );
  }

  if (isError || !pr) {
    return (
      <ErrorState
        fullScreen
        title={t("detail.loadErrorTitle")}
        body={error instanceof ApiError ? error.message : t("detail.loadErrorBody", { number: prNumber })}
        onRetry={() => refetch()}
      />
    );
  }

  // Reviews come newest-first; each is one agent's run.
  const runs = reviews ?? [];
  const findingsCount = runs.reduce((n, r) => n + r.findings.length, 0);
  const traceReview = traceRunId ? runs.find((r) => r.run_id === traceRunId) : undefined;

  return (
    <>
      <PrDetailHeader
        pr={pr}
        prId={prId}
        tab={tab}
        findingsCount={findingsCount}
        githubUrl={activeRepo ? githubPrUrl(activeRepo.full_name, pr.number) : null}
        onSetTab={setTab}
        onRunStart={() => setTab("findings")}
      />

      <div style={s.content}>
        {tab === "overview" && <OverviewTab prId={prId} prBody={pr.body} onPrRefresh={() => refetch()} />}
        {tab === "findings" && <FindingsTab prId={prId} prCommits={pr.commits} onOpenTrace={openTrace} />}
        {tab === "diff" && (
          <DiffTab
            prId={prId}
            filesCount={pr.files_count}
            files={pr.files}
            canComment={pr.status === "open"}
          />
        )}
      </div>

      {traceRunId && (
        <RunTraceDrawer
          // Keyed by run: switching ?trace= starts from a fresh drawer (tab, open sections, copy state).
          key={traceRunId}
          runId={traceRunId}
          // A run that is still in progress streams its live log.
          running={liveRunIds.includes(traceRunId)}
          prNumber={pr.number}
          findings={traceReview?.findings ?? []}
          agentName={traceReview?.agent_name ?? null}
          onClose={closeTrace}
        />
      )}
    </>
  );
}
