"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { parseStatsPeriod, type StatsPeriod } from "@/lib/agentStats";
import { useGetAgentPerformance } from "@/lib/hooks/useGetAgentPerformance";
import { AgentPerfTable } from "./AgentPerfTable";
import { ComparabilityCaveat } from "./ComparabilityCaveat";
import { SKELETON_CARDS } from "./constants";
import { CostBreakdown } from "./CostBreakdown";
import { PerformanceSummary } from "./PerformanceSummary";
import { PeriodPicker } from "./PeriodPicker";
import { s } from "./styles";

/** /agent-performance: which agents earn their keep over 7 / 30 / 90 days (CI-AC30–33).
 *  The period lives in `?days=` so a reload or a shared link keeps it. */
export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance.page");
  const router = useRouter();
  const search = useSearchParams();
  const days = parseStatsPeriod(search.get("days"));
  const { data, isLoading, isError, refetch } = useGetAgentPerformance(days);

  const setDays = (next: StatsPeriod) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("days", String(next));
    router.replace(`/agent-performance?${sp.toString()}`, { scroll: false });
  };

  const active = data ? data.agents.filter((a) => a.runs > 0) : [];

  return (
    <AppShell crumb={[{ label: t("crumb") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <div style={s.headerRight}>
            <PeriodPicker days={days} onChange={setDays} />
          </div>
        </div>

        {isLoading && (
          <div role="status" aria-label={t("loading")} style={s.skeletons}>
            <div style={s.skeletonCards}>
              {SKELETON_CARDS.map((key) => (
                <Skeleton key={key} height={96} />
              ))}
            </div>
            <Skeleton height={220} />
          </div>
        )}
        {isError && <ErrorState body={t("loadError")} onRetry={() => refetch()} />}
        {data && data.runs_total === 0 && (
          <EmptyState icon="Activity" title={t("emptyTitle")} body={t("emptyBody")} />
        )}
        {data && data.runs_total > 0 && (
          <>
            <PerformanceSummary data={data} />
            {!data.comparable && (
              <ComparabilityCaveat agents={active} sharedTaskCount={data.shared_task_count} />
            )}
            <AgentPerfTable rows={data.agents} days={data.window_days} />
            <CostBreakdown data={data} />
          </>
        )}
      </div>
    </AppShell>
  );
}
