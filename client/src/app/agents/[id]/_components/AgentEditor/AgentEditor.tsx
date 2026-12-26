/* AgentEditor — agent editor tabs: Config (model + system prompt), Skills (linked
   skills, in prompt order) and Context (attached repository documents) and
   Evals (cases, run, metrics). Later milestones add Stats/CI. Tab state lives in ?tab=. */
"use client";

import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab/ContextTab";
import { SkillsTab } from "./_components/SkillsTab/SkillsTab";
import { EvalsTab } from "../EvalsTab/EvalsTab";
import { CiTab } from "./_components/CiTab/CiTab";
import { StatsTab } from "./_components/StatsTab/StatsTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function AgentEditor({ agent, tab, onTab }: { agent: Agent; tab: string; onTab: (t: string) => void }) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        {/* Keyed by agent: switching agents starts the form from that agent's values. */}
        {tab === "config" && <ConfigTab key={agent.id} agent={agent} />}
        {tab === "skills" && <SkillsTab agentId={agent.id} />}
        {tab === "context" && <ContextTab agentId={agent.id} />}
        {tab === "evals" && <EvalsTab agentId={agent.id} />}
        {tab === "stats" && <StatsTab agentId={agent.id} />}
        {tab === "ci" && <CiTab agent={agent} />}
      </div>
    </div>
  );
}
