"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { StatsEmptyWindow } from "@/components/StatsEmptyWindow/StatsEmptyWindow";
import { StatsToolbar } from "@/components/StatsToolbar/StatsToolbar";
import { useGetAgentPerformance } from "@/lib/hooks/useGetAgentPerformance";
import { useRefetchAgentStats } from "@/lib/hooks/useRefetchAgentStats";
import { useStatsWindowParam } from "@/lib/hooks/useStatsWindowParam";
import { AgentPerfTable } from "./AgentPerfTable";
import { ComparabilityCaveat } from "./ComparabilityCaveat";
import { CostBreakdown } from "./CostBreakdown";
import { PerformanceSkeleton } from "./PerformanceSkeleton";
import { PerformanceSummary } from "./PerformanceSummary";
import { s } from "./styles";

/** /agent-performance: which agents earn their keep over the chosen window. The window lives in the
 *  page URL (`days` or `from`/`to`) so a reload or a shared link keeps it. Only GET requests leave this
 *  screen apart from Sync CI's one POST; sorting and expanding a row never call the API (APD-AC28). */
export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const { window: param, setWindow } = useStatsWindowParam();
  const { data, error, isPending, isError, isFetching, refetch } = useGetAgentPerformance(param);
  const refetchStats = useRefetchAgentStats();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerView, setPickerView] = useState<"presets" | "custom">("presets");

  const openCustomRange = () => {
    setPickerView("custom");
    setPickerOpen(true);
  };
  const onPickerOpenChange = (open: boolean) => {
    setPickerOpen(open);
    if (!open) setPickerView("presets");
  };

  return (
    <AppShell crumb={[{ label: t("page.crumb") }]} onRefresh={() => void refetchStats()}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>{t("page.title")}</h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <div style={s.headerRight}>
            <StatsToolbar
              param={param}
              onApply={setWindow}
              window={isError || isPending ? undefined : data?.window}
              dataSince={data?.data_since}
              pickerOpen={pickerOpen}
              onPickerOpenChange={onPickerOpenChange}
              pickerInitialView={pickerView}
            />
          </div>
        </div>

        {isPending || (isError && isFetching) ? (
          <PerformanceSkeleton />
        ) : isError || !data ? (
          <ErrorState
            body={`${t("page.loadError")} ${error?.message ?? ""}`.trim()}
            onRetry={() => void refetch()}
          />
        ) : data.agent_count === 0 ? (
          <EmptyState
            icon="Cpu"
            title={t("empty.noAgentsTitle")}
            body={
              <>
                {t("empty.noAgentsBody")}{" "}
                <Link href="/agents" style={s.link}>
                  {t("empty.createAgent")}
                </Link>
              </>
            }
          />
        ) : data.runs_total === 0 ? (
          <StatsEmptyWindow
            window={data.window}
            neverRan={data.data_since === null ? "all" : undefined}
            onShow90={() => setWindow({ days: 90 })}
            onCustomRange={openCustomRange}
          />
        ) : (
          <>
            <PerformanceSummary data={data} />
            {!data.comparable && (
              <ComparabilityCaveat
                agents={data.agents.filter((a) => a.runs > 0)}
                sharedTaskCount={data.shared_task_count}
              />
            )}
            <AgentPerfTable rows={data.agents} window={param} deletedRuns={data.deleted_agent_runs} />
            <CostBreakdown data={data} />
          </>
        )}
      </div>
    </AppShell>
  );
}
