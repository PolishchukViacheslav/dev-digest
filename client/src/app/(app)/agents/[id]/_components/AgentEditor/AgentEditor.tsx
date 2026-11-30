/* AgentEditor — agent editor tabs: Config (model + system prompt) and Skills (linked
   skills, in prompt order). Later milestones add Evals/Stats/CI. Tab state lives in ?tab=. */
"use client";

import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { AGENT_TABS, type AgentTab } from "../../../constants";
import { toAgentTab } from "../../../helpers";
import { ConfigTab } from "./_components/ConfigTab/ConfigTab";
import { SkillsTab } from "./_components/SkillsTab/SkillsTab";
import { TAB_META } from "./constants";
import { s } from "./styles";

export function AgentEditor({
  agent,
  tab,
  onTab,
}: {
  agent: Agent;
  tab: AgentTab;
  onTab: (t: AgentTab) => void;
}) {
  const t = useTranslations("agents");
  const tabs = AGENT_TABS.map((key) => ({ key, label: t(TAB_META[key].labelKey), icon: TAB_META[key].icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(key) => onTab(toAgentTab(key))} pad="0 24px" />
      </div>
      <div style={s.body}>
        {/* Keyed by agent: switching agents starts the form from that agent's values. */}
        {tab === "config" && <ConfigTab key={agent.id} agent={agent} />}
        {tab === "skills" && <SkillsTab agentId={agent.id} />}
      </div>
    </div>
  );
}
