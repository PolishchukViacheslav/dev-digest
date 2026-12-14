/* EvalsTab — Skill Editor "Evals" tab (mockup 7): the agent the skill's cases run with, then the shared
   cases panel (Run all evals, New eval case, per-case run / edit / delete). A skill's cases run with ONE
   agent's prompt, model and strategy, with only this skill attached. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormField, SelectInput } from "@devdigest/ui";
import { EvalCasesPanel } from "@/components/EvalCasesPanel/EvalCasesPanel";
import { useAgents } from "@/lib/hooks/agents";
import { useGetOwnerEvalRuns } from "@/lib/hooks/useGetOwnerEvalRuns";
import { skillOwner } from "@/lib/queries/evalQueries";
import { defaultRunAgentId } from "./helpers";
import { s } from "./styles";

export function EvalsTab({ skillId, skillName }: { skillId: string; skillName: string }) {
  const t = useTranslations("skills.detail.editor.evals");
  const owner = skillOwner(skillId);
  const agents = useAgents();
  const runs = useGetOwnerEvalRuns(owner);
  // Only an explicit pick is state; the default follows the latest run and the agent list.
  const [picked, setPicked] = useState<string | null>(null);
  const agentList = agents.data ?? [];
  const agentId =
    picked && agentList.some((a) => a.id === picked) ? picked : defaultRunAgentId(runs.data?.runs ?? [], agentList);

  const options = agentList.map((a) => ({
    value: a.id,
    label: a.enabled ? a.name : t("agentDisabled", { name: a.name }),
  }));

  return (
    <div style={s.wrap}>
      <div style={s.picker}>
        {agents.isSuccess && agentList.length === 0 ? (
          <p style={s.muted}>{t("noAgents")}</p>
        ) : (
          <FormField label={t("runWith")} hint={t("runWithHint")}>
            <SelectInput value={agentId ?? ""} onChange={setPicked} options={options} mono={false} />
          </FormField>
        )}
      </div>
      <EvalCasesPanel owner={owner} ownerName={skillName} runAgentId={agentId ?? undefined} />
    </div>
  );
}
