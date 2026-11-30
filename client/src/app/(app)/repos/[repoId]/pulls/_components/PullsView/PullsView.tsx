/* PR list — /repos/:repoId/pulls. Ported from screen_dashboard.jsx; fetches GET /repos/:id/pulls (F1).
   The status filter, sort order and text filter live in the URL (?status, ?sort, ?q), so they survive
   reload and back navigation and can be shared; changing them doesn't call the Next server. */
"use client";

import React from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AutoTriggerStatus, EmptyState, ErrorState } from "@devdigest/ui";
import type { PrMeta, PrStatus } from "@devdigest/shared";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { RepoNotFound } from "@/components/RepoNotFound";
import { ApiError } from "@/lib/api";
import { useGetPulls } from "@/lib/hooks/useGetPulls";
import { useRefreshRepo } from "@/lib/hooks/useRefreshRepo";
import { useUpdateSearchParams } from "@/lib/hooks/useUpdateSearchParams";
import { useActiveRepo, useRepoNotFound } from "@/lib/repoContext";
import { SEARCH_PARAM } from "@/lib/routes";
import { COLUMN_KEYS, DEFAULT_PULL_SORT, DEFAULT_STATUS_FILTER, OPEN_STATUSES } from "../../constants";
import { toPullSort, visiblePulls } from "../../helpers";
import { FilterBar } from "../FilterBar/FilterBar";
import { PRRow } from "../PRRow/PRRow";
import { PullRowsSkeleton } from "./PullsSkeleton";
import { s } from "./styles";

const OPEN_STATUS_SET: ReadonlySet<PrStatus> = new Set(OPEN_STATUSES);

export function PullsView({ repoId }: { repoId: string }) {
  const t = useTranslations("prReview");
  const search = useSearchParams();
  const updateSearch = useUpdateSearchParams();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const pullsQuery = useGetPulls(repoId);
  const refresh = useRefreshRepo();
  const pulls = pullsQuery.data;

  // Default to "needs review" — the most actionable filter on open. Written always, so "all" sticks
  // over the default.
  const status = search.get(SEARCH_PARAM.status) ?? DEFAULT_STATUS_FILTER;
  const sort = toPullSort(search.get(SEARCH_PARAM.sort));
  // The box keeps its own text, so typing never waits for the router; the URL gets a copy.
  const [query, setQuery] = React.useState(() => search.get(SEARCH_PARAM.query) ?? "");
  const onQuery = (value: string) => {
    setQuery(value);
    updateSearch({ [SEARCH_PARAM.query]: value.trim() ? value : null });
  };

  const repoName = activeRepo?.full_name ?? repoId;
  usePageCrumb([{ label: repoName, mono: true }, { label: t("list.breadcrumb") }]);

  // Stale/unknown :repoId → friendly empty state instead of a 404 error.
  if (repoNotFound) return <RepoNotFound />;

  const openCount = (pulls ?? []).filter((p) => OPEN_STATUS_SET.has(p.status)).length;
  const needsReviewCount = (pulls ?? []).filter((p) => p.status === "needs_review").length;

  return (
    <>
      <div style={s.pageHeader}>
        <div>
          <h1 style={s.pageTitle}>{t("list.title")}</h1>
          <p style={s.pageSubtitle}>
            {pulls
              ? t("list.summary", { open: openCount, needsReview: needsReviewCount })
              : t("list.loading")}
          </p>
        </div>
        <div style={s.headerActions}>
          <AutoTriggerStatus on={false} />
        </div>
      </div>

      <div style={s.tableCard}>
        <FilterBar
          active={status}
          onActive={(next) => updateSearch({ [SEARCH_PARAM.status]: next })}
          query={query}
          onQuery={onQuery}
          sort={sort}
          onSort={(next) => {
            const nextSort = toPullSort(next);
            updateSearch({ [SEARCH_PARAM.sort]: nextSort === DEFAULT_PULL_SORT ? null : nextSort });
          }}
          onRefresh={() => refresh.mutate({ repoId })}
          refreshing={refresh.isPending}
        />
        <div style={s.headRow}>
          {COLUMN_KEYS.map((key, i) => (
            <div key={key} style={s.headCell(i === COLUMN_KEYS.length - 1)}>
              {t(`list.columns.${key}`)}
            </div>
          ))}
        </div>
        <PullsTableBody
          repoId={repoId}
          status={status}
          shown={pulls ? visiblePulls(pulls, { status, query, sort }) : []}
          query={pullsQuery}
        />
      </div>
    </>
  );
}

/** The table rows: a skeleton while loading, the error, an empty state, or one row per PR. */
function PullsTableBody({
  repoId,
  status,
  shown,
  query,
}: {
  repoId: string;
  status: string;
  shown: PrMeta[];
  query: ReturnType<typeof useGetPulls>;
}) {
  const t = useTranslations("prReview");
  if (query.isLoading) return <PullRowsSkeleton />;
  if (query.isError) {
    return (
      <ErrorState
        title={t("list.errorTitle")}
        body={query.error instanceof ApiError ? query.error.message : t("list.errorBody")}
        onRetry={() => query.refetch()}
      />
    );
  }
  if (shown.length === 0) {
    return (
      <EmptyState
        icon="GitPullRequest"
        title={t("list.emptyTitle")}
        body={status === "all" ? t("list.emptyAllBody") : t("list.emptyStatusBody", { status })}
      />
    );
  }
  // The UPDATED column counts back from when the list was fetched (it re-syncs while open).
  return shown.map((pr) => <PRRow key={pr.number} pr={pr} repoId={repoId} now={query.dataUpdatedAt} />);
}
