/* EvalsTab — Skill Editor "Evals" tab (mockup 7): the agent the skill's cases run with, then the shared
   cases panel (Run all evals, New eval case, per-case run / edit / delete). A skill's cases run with ONE
   agent's prompt, model and strategy, with only this skill attached. The pick lives in the page view, so
   the header "Run on evals" uses the same agent. */
"use client";

import { useTranslations } from "next-intl";
import { FormField, SelectInput } from "@devdigest/ui";
import { EvalCasesPanel } from "@/components/EvalCasesPanel/EvalCasesPanel";
import { skillOwner } from "@/lib/queries/evalQueries";
import { useSkillRunAgent } from "../../../../useSkillRunAgent";
import { s } from "./styles";

type EvalsTabProps = {
  skillId: string;
  skillName: string;
  /** The agent picked in "Run with agent"; null = the default. */
  pickedAgentId: string | null;
  onPickAgent: (agentId: string) => void;
};

export function EvalsTab({ skillId, skillName, pickedAgentId, onPickAgent }: EvalsTabProps) {
  const t = useTranslations("skills.detail.editor.evals");
  const owner = skillOwner(skillId);
  // Only an explicit pick is state; the default follows the latest run and the agent list.
  const { agentId, agents: agentList, agentsLoaded } = useSkillRunAgent(skillId, pickedAgentId);

  const options = agentList.map((a) => ({
    value: a.id,
    label: a.enabled ? a.name : t("agentDisabled", { name: a.name }),
  }));

  return (
    <div style={s.wrap}>
      <div style={s.picker}>
        {agentsLoaded && agentList.length === 0 ? (
          <p style={s.muted}>{t("noAgents")}</p>
        ) : (
          <FormField label={t("runWith")} hint={t("runWithHint")}>
            <SelectInput value={agentId ?? ""} onChange={onPickAgent} options={options} mono={false} />
          </FormField>
        )}
      </div>
      <EvalCasesPanel owner={owner} ownerName={skillName} runAgentId={agentId ?? undefined} />
    </div>
  );
}
