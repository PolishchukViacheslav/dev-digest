"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { EmptyState } from "@devdigest/ui";
import { useGetCiRuns } from "@/lib/hooks/useGetCiRuns";
import { useRefreshCi } from "@/lib/hooks/useRefreshCi";
import { CiRunsTable } from "@/components/CiRunsTable";
import { RunTraceSlot } from "@/components/RunTraceSlot/RunTraceSlot";
import { s } from "./styles";

/** CI Runs page — lists all CI runs with filters. */
export function CiRunsView() {
  const t = useTranslations("ci.runs");
  const searchParams = useSearchParams();

  const filters = {
    days: parseInt(searchParams.get("days") || "7"),
    agent: searchParams.get("agent") || undefined,
    repo: searchParams.get("repo") || undefined,
    status: searchParams.get("status") || undefined,
    source: searchParams.get("source") || undefined,
  };

  const { data: runs } = useGetCiRuns(filters);
  const refresh = useRefreshCi();

  const handleRefresh = () => {
    refresh.mutate();
  };

  React.useEffect(() => {
    // Refresh on mount
    handleRefresh();

    // Set up auto-refresh every 60 seconds while page is visible
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        handleRefresh();
      }
    }, 60000);

    return () => {
      clearInterval(interval);
    };
  }, []);

  if (!runs || runs.length === 0) {
    return (
      <div style={s.wrap}>
        <div style={s.header}>
          <h1 style={s.h1}>{t("title")}</h1>
          <p style={s.subtitle}>{t("subtitle")}</p>
        </div>
        <EmptyState icon="Workflow" title={t("emptyTitle")} />
        <RunTraceSlot />
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <div>
          <h1 style={s.h1}>{t("title")}</h1>
          <p style={s.subtitle}>{t("subtitle")}</p>
        </div>
        <div style={s.headerActions}>
          <div style={s.autoRefresh}>
            <span style={s.dot} />
            {t("autoRefresh")}
          </div>
          <button onClick={handleRefresh} disabled={refresh.isPending} style={s.refreshBtn}>
            {refresh.isPending ? t("refreshing") : t("refresh")}
          </button>
        </div>
      </div>

      <CiRunsTable runs={runs} />
      <RunTraceSlot />
    </div>
  );
}
