/* SkillEditor — the open skill's tabs (Config, Preview, Evals, Versions, Stats, Context). Tab state lives in ?tab= (owned by the page view). */
"use client";

import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SKILL_TABS, type SkillTab } from "../../constants";
import { toSkillTab } from "../../helpers";
import { ConfigTab } from "./_components/ConfigTab/ConfigTab";
import { ContextTab } from "./_components/ContextTab/ContextTab";
import { EvalsTab } from "./_components/EvalsTab/EvalsTab";
import { PreviewTab } from "./_components/PreviewTab/PreviewTab";
import { StatsTab } from "./_components/StatsTab/StatsTab";
import { VersionsTab } from "./_components/VersionsTab/VersionsTab";
import { s } from "./styles";

export function SkillEditor({
  skill,
  tab,
  onTab,
  evalAgentId,
  onEvalAgent,
}: {
  skill: Skill;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  /** Agent picked for the skill's eval runs (shared with the header "Run on evals"); null = default. */
  evalAgentId: string | null;
  onEvalAgent: (agentId: string) => void;
}) {
  const t = useTranslations("skills");
  const tabs = SKILL_TABS.map((tb) => ({
    key: tb.key,
    label: t(`detail.editor.tabs.${tb.key}`),
    icon: tb.icon,
  }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(key) => onTab(toSkillTab(key))} pad="0 24px" />
      </div>
      <div style={s.body}>
        {/* Keyed by skill: opening another skill starts the form from that skill's values. */}
        {tab === "config" && <ConfigTab key={skill.id} skill={skill} />}
        {tab === "preview" && <PreviewTab body={skill.body} />}
        {tab === "evals" && (
          <EvalsTab
            key={skill.id}
            skillId={skill.id}
            skillName={skill.name}
            pickedAgentId={evalAgentId}
            onPickAgent={onEvalAgent}
          />
        )}
        {tab === "versions" && <VersionsTab skillId={skill.id} currentVersion={skill.version} />}
        {tab === "stats" && <StatsTab skillId={skill.id} />}
        {tab === "context" && <ContextTab key={skill.id} skillId={skill.id} />}
      </div>
    </div>
  );
}
