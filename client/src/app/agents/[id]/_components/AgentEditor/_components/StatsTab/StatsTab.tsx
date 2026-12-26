import { useTranslations } from "next-intl";
import { Card, Donut, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { RunTraceSlot } from "@/components/RunTraceSlot/RunTraceSlot";
import { MEMORY_BAR_COLOR } from "@/lib/agentStats";
import { useGetAgentStats } from "@/lib/hooks/useGetAgentStats";
import { categorySegments } from "./helpers";
import { RunHistoryTable } from "./RunHistoryTable";
import { SeverityWeeklyBars } from "./SeverityWeeklyBars";
import { StatsSummary } from "./StatsSummary";
import { UsageList } from "./UsageList";
import { s } from "./styles";

const DONUT_SIZE = 120;
/** One placeholder per KPI card while loading. */
const SKELETON_CARDS = ["runs", "cost", "duration", "accept"] as const;

const formatCount = (n: number) => String(n);

/** The agent editor's Stats tab: the last 30 days of local and CI runs (CI-AC26–29, design §9).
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
  const { data: stats, isLoading, isError, refetch } = useGetAgentStats(agentId);

  if (isLoading) {
    return (
      <div role="status" aria-label={t("loading")} style={s.skeletons}>
        <div style={s.skeletonCards}>
          {SKELETON_CARDS.map((key) => (
            <Skeleton key={key} height={96} />
          ))}
        </div>
        <Skeleton height={180} />
        <Skeleton height={220} />
      </div>
    );
  }
  if (isError || !stats) return <ErrorState body={t("loadError")} onRetry={() => refetch()} />;
  if (stats.runs === 0 && stats.run_history.length === 0) {
    return <EmptyState icon="Activity" title={t("emptyTitle")} body={t("emptyBody")} />;
  }

  const segments = categorySegments(stats.findings_by_category);

  return (
    <div style={s.wrap}>
      <StatsSummary stats={stats} />

      <div style={s.grid}>
        <Card>
          <SectionLabel icon="Sparkles">{t("topSkills")}</SectionLabel>
          <UsageList
            items={stats.top_skills.map((sk) => ({ label: sk.name, share: sk.share }))}
            emptyText={t("noSkills")}
          />
        </Card>
        <Card>
          <SectionLabel icon="Database">{t("topMemory")}</SectionLabel>
          <UsageList
            items={stats.top_memory.map((m) => ({ label: m.text, share: m.share }))}
            color={MEMORY_BAR_COLOR}
            emptyText={t("noMemory")}
          />
        </Card>
      </div>

      <div style={s.grid}>
        <Card>
          <SectionLabel icon="BarChart">{t("bySeverity")}</SectionLabel>
          <SeverityWeeklyBars weeks={stats.findings_by_week} />
        </Card>
        <Card>
          <SectionLabel icon="Tag">{t("byCategory")}</SectionLabel>
          {segments.length === 0 ? (
            <p style={s.muted}>{t("noFindings")}</p>
          ) : (
            <div style={s.donutWrap}>
              <Donut segments={segments} size={DONUT_SIZE} formatValue={formatCount} />
            </div>
          )}
        </Card>
      </div>

      <SectionLabel icon="History">{t("history")}</SectionLabel>
      <RunHistoryTable runs={stats.run_history} />
    </div>
  );
}
