"use client";

import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { useGetEvalDashboard } from "@/lib/hooks/useGetEvalDashboard";
import { AgentEvalCard } from "./AgentEvalCard";
import { RecentRunsTable } from "./RecentRunsTable";
import { s } from "./styles";

/** /eval: every agent's latest eval metrics and trend, plus the recent runs of all agents. */
export function EvalDashboardView() {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useGetEvalDashboard();
  const crumb = [{ label: t("page.crumbSkillsLab") }, { label: t("page.crumbEvalDashboard") }];

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.h1}>{t("dashboard.title")}</h1>
          <p style={s.subtitle}>{t("dashboard.subtitle")}</p>
        </div>

        {isLoading && (
          <div role="status" style={s.skeletons} aria-label={t("dashboard.loading")}>
            <Skeleton height={64} />
            <Skeleton height={64} />
            <Skeleton height={64} />
          </div>
        )}
        {isError && <ErrorState body={t("common.loadError")} onRetry={() => refetch()} />}
        {data && data.agents.length === 0 && (
          <EmptyState icon="Gauge" title={t("dashboard.title")} body={t("dashboard.empty")} />
        )}
        {data && data.agents.length > 0 && (
          <>
            <ul style={s.list}>
              {data.agents.map((a) => (
                <AgentEvalCard key={a.id} agent={a} />
              ))}
            </ul>
            <h2 style={s.h2}>{t("dashboard.recentRuns")}</h2>
            <RecentRunsTable runs={data.recent_runs.slice(0, 20)} />
          </>
        )}
      </div>
    </AppShell>
  );
}
