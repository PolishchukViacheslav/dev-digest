import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { RunTraceSlot } from "@/components/RunTraceSlot/RunTraceSlot";
import { StatsEmptyWindow } from "@/components/StatsEmptyWindow/StatsEmptyWindow";
import { StatsToolbar } from "@/components/StatsToolbar/StatsToolbar";
import { MEMORY_BAR_COLOR } from "@/lib/agentStats";
import { useGetAgentStats } from "@/lib/hooks/useGetAgentStats";
import { useStatsWindowParam } from "@/lib/hooks/useStatsWindowParam";
import { FindingsByCategory } from "./FindingsByCategory";
import { RunHistoryTable } from "./RunHistoryTable";
import { SeverityBucketBars } from "./SeverityBucketBars";
import { StatsSummary } from "./StatsSummary";
import { UsageList } from "./UsageList";
import { s } from "./styles";

/** One placeholder per KPI card while loading. */
const SKELETON_CARDS = ["runs", "cost", "duration", "accept"] as const;

/** The agent editor's Stats tab for the window in the page URL: local and CI runs together (APD-AC19).
 *  "View trace" in the run history opens the run's trace in place (`?trace=`). */
export function StatsTab({ agentId }: { agentId: string }) {
  return (
    <>
      <StatsContent agentId={agentId} />
      <RunTraceSlot />
    </>
  );
}

function StatsContent({ agentId }: { agentId: string }) {
  const t = useTranslations("agentPerformance.statsTab");
  const { window: param, setWindow } = useStatsWindowParam();
  const { data: stats, error, isPending, isError, isFetching, refetch } = useGetAgentStats(agentId, param);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerView, setPickerView] = useState<"presets" | "custom">("presets");

  const toolbar = (
    <div style={s.toolbar}>
      <StatsToolbar
        param={param}
        onApply={setWindow}
        window={stats?.window}
        dataSince={stats?.data_since}
        pickerOpen={pickerOpen}
        onPickerOpenChange={(open) => {
          setPickerOpen(open);
          if (!open) setPickerView("presets");
        }}
        pickerInitialView={pickerView}
      />
    </div>
  );

  // A Retry keeps the error status while it fetches: no figure may show then either.
  if (isPending || (isError && isFetching)) {
    return (
      <>
        {toolbar}
        <div role="status" aria-label={t("loading")} style={s.skeletons}>
          <div style={s.skeletonCards}>
            {SKELETON_CARDS.map((key) => (
              <Skeleton key={key} height={96} />
            ))}
          </div>
          <Skeleton height={180} />
          <Skeleton height={220} />
        </div>
      </>
    );
  }
  if (isError) {
    return (
      <>
        {toolbar}
        <ErrorState body={`${t("loadError")} ${error.message}`.trim()} onRetry={() => refetch()} />
      </>
    );
  }
  if (stats.runs === 0) {
    return (
      <>
        {toolbar}
        <StatsEmptyWindow
          window={stats.window}
          neverRan={stats.data_since === null ? "agent" : undefined}
          onShow90={() => setWindow({ days: 90 })}
          onCustomRange={() => {
            setPickerView("custom");
            setPickerOpen(true);
          }}
        />
      </>
    );
  }

  return (
    <>
      {toolbar}
      <div style={s.wrap}>
        <StatsSummary stats={stats} />

        <div style={s.grid}>
          <Card>
            <SectionLabel icon="Sparkles">{t("topSkills")}</SectionLabel>
            <UsageList
              items={stats.top_skills.map((sk) => ({ label: sk.name, share: sk.share }))}
              caption={t("skillsCaption")}
              emptyText={t("noSkills")}
            />
          </Card>
          <Card>
            <SectionLabel icon="Database">{t("topMemory")}</SectionLabel>
            <UsageList
              items={stats.top_memory.map((m) => ({ label: m.text, share: m.share }))}
              caption={t("memoryCaption")}
              color={MEMORY_BAR_COLOR}
              emptyText={t("noMemoryInPeriod")}
            />
          </Card>
        </div>

        <div style={s.grid}>
          <Card>
            <SectionLabel icon="BarChart">{t("bySeverity")}</SectionLabel>
            <SeverityBucketBars buckets={stats.findings_by_bucket} unit={stats.window.series_unit} />
          </Card>
          <Card>
            <SectionLabel icon="Tag">{t("byCategory")}</SectionLabel>
            <FindingsByCategory rows={stats.findings_by_category} />
          </Card>
        </div>

        <SectionLabel icon="History">{t("history")}</SectionLabel>
        <RunHistoryTable runs={stats.run_history} />
      </div>
    </>
  );
}
