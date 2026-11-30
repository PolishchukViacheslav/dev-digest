/* StatsTab — how a skill is used: agents linked to it, version count, findings in the
   last 30 days by category. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useGetSkillStats } from "@/lib/hooks/useGetSkillStats";
import { routes } from "@/lib/routes";
import { s } from "./styles";

export function StatsTab({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const { data: stats, isLoading, isError, refetch } = useGetSkillStats(skillId);

  if (isLoading) return <Skeleton height={200} />;
  if (isError || !stats) {
    return <ErrorState body={t("detail.editor.stats.loadError")} onRetry={() => refetch()} />;
  }

  const categories = Object.entries(stats.findings_by_category).sort(([, a], [, b]) => b - a);
  const maxCount = Math.max(1, ...categories.map(([, count]) => count));
  const tiles = [
    {
      key: "usedBy",
      label: t("detail.editor.stats.usedBy"),
      value: `${stats.used_by_count} ${t("detail.editor.stats.usedByUnit")}`,
    },
    { key: "versions", label: t("detail.editor.stats.versions"), value: String(stats.version_count) },
    { key: "findings", label: t("detail.editor.stats.findings30d"), value: String(stats.findings_last_30d) },
  ];

  return (
    <div style={s.wrap}>
      <dl style={s.tiles}>
        {tiles.map((tile) => (
          <div key={tile.key} style={s.tile}>
            <dt style={s.tileLabel}>{tile.label}</dt>
            <dd className="tnum" style={s.tileValue}>
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>

      <section>
        <SectionLabel icon="Cpu">{t("detail.editor.stats.agentsUsing")}</SectionLabel>
        {stats.agents.length === 0 ? (
          <p style={s.muted}>{t("detail.editor.stats.noAgents")}</p>
        ) : (
          <ul style={s.list}>
            {stats.agents.map((agent) => (
              <li key={agent.id}>
                <Link href={routes.agent(agent.id, { tab: "skills" })} style={s.agentLink}>
                  {agent.name} →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionLabel icon="BarChart">{t("detail.editor.stats.findingsByCategory")}</SectionLabel>
        {categories.length === 0 ? (
          <p style={s.muted}>{t("detail.editor.stats.noFindings")}</p>
        ) : (
          <ul style={s.list}>
            {categories.map(([category, count]) => (
              <li key={category} style={s.barRow}>
                <span style={s.barLabel}>{category}</span>
                <span aria-hidden="true" style={s.barTrack}>
                  <span style={s.bar((count / maxCount) * 100)} />
                </span>
                <span className="tnum" style={s.barCount}>
                  {count}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
