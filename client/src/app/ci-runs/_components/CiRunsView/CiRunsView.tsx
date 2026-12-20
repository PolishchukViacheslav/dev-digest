"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { CiRefreshNotice } from "@/components/CiRunsTable/CiRefreshNotice";
import { CiRunsTable } from "@/components/CiRunsTable/CiRunsTable";
import { CiRunsTableSkeleton } from "@/components/CiRunsTable/CiRunsTableSkeleton";
import { RunTraceSlot } from "@/components/RunTraceSlot/RunTraceSlot";
import { useAgents } from "@/lib/hooks/agents";
import { useGetCiRuns } from "@/lib/hooks/useGetCiRuns";
import { useRefreshCi } from "@/lib/hooks/useRefreshCi";
import type { CiRunsFilter } from "@/lib/queries/ciQueries";
import { useActiveRepo } from "@/lib/repo-context";
import { CiRunsFilters } from "./CiRunsFilters";
import { AUTO_REFRESH_MS } from "./constants";
import { isFiltered, parseRunsFilter, repoOptions, runsFilterSearch, setupCiHref } from "./helpers";
import { s } from "./styles";

/** /ci-runs: the workspace's ingested CI runs with filters kept in the URL. Refreshes from GitHub
 *  once on open, every 60 s while the page is visible, and on "Refresh" (CI-AC19, CI-AC20, CI-AC21). */
export function CiRunsView() {
  const t = useTranslations("ci");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filter = parseRunsFilter(searchParams);

  const runs = useGetCiRuns(filter);
  const refresh = useRefreshCi();
  const { data: agents } = useAgents();
  const { repos } = useActiveRepo();
  useAutoRefresh(refresh);

  const setFilter = (patch: Partial<CiRunsFilter>) => {
    router.replace(`${pathname ?? "/ci-runs"}${runsFilterSearch({ ...filter, ...patch })}`, {
      scroll: false,
    });
  };

  const rows = runs.data ?? [];
  const filtered = isFiltered(filter);

  return (
    <AppShell crumb={[{ label: t("page.crumb") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>{t("runs.title")}</h1>
            <p style={s.subtitle}>{t("runs.subtitle")}</p>
          </div>
          <div style={s.headerActions}>
            <span style={s.autoRefresh}>
              <span aria-hidden="true" style={s.dot} />
              {t("runs.autoRefresh")}
            </span>
            <Button
              kind="secondary"
              size="sm"
              icon="RefreshCw"
              loading={refresh.isPending}
              onClick={() => refresh.mutate()}
            >
              {t("runs.refresh")}
            </Button>
          </div>
        </div>

        <div style={s.notice}>
          <CiRefreshNotice result={refresh.data ?? null} error={refresh.error} />
        </div>

        <CiRunsFilters
          filter={filter}
          agents={agents ?? []}
          repos={repoOptions(
            repos.map((r) => r.full_name),
            rows.map((r) => r.repo),
            filter.repo,
          )}
          onChange={setFilter}
        />

        <div style={s.content}>
          {runs.isLoading ? (
            <CiRunsTableSkeleton />
          ) : runs.isError ? (
            <ErrorState
              title={t("runs.loadError")}
              body={runs.error.message}
              onRetry={() => runs.refetch()}
            />
          ) : rows.length > 0 ? (
            <CiRunsTable runs={rows} />
          ) : filtered ? (
            <EmptyState
              icon="Filter"
              title={t("runs.emptyFilteredTitle")}
              body={t("runs.emptyFilteredBody")}
            />
          ) : (
            <EmptyState
              icon="Workflow"
              title={t("runs.emptyTitle")}
              body={t("runs.emptyBody")}
              cta={t("runs.emptyCta")}
              onCta={() => router.push(setupCiHref(agents))}
            />
          )}
        </div>
        <RunTraceSlot />
      </div>
    </AppShell>
  );
}

/** One refresh when the page opens, then one every AUTO_REFRESH_MS while the document is visible,
 *  never two at once. The latest mutation is read through a ref, so the interval is set up once. */
function useAutoRefresh(refresh: ReturnType<typeof useRefreshCi>) {
  const latest = React.useRef(refresh);
  React.useEffect(() => {
    latest.current = refresh;
  });

  const started = React.useRef(false);
  React.useEffect(() => {
    const run = () => {
      if (!latest.current.isPending) latest.current.mutate();
    };
    // Strict Mode runs effects twice in development: refresh on open only once.
    if (!started.current) {
      started.current = true;
      run();
    }
    const id = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, []);
}
