/* RunSkillEvalsButton — "Run on evals" in the Skill Editor header: starts a suite run of the skill's cases
   with the agent picked in the Evals tab (else its default) and opens the Evals tab, where progress shows.
   Disabled while a run of this skill is running. */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { evalErrorText } from "@/lib/evalErrors";
import { useGetOwnerEvalRuns } from "@/lib/hooks/useGetOwnerEvalRuns";
import { useStartOwnerEvalRun } from "@/lib/hooks/useStartOwnerEvalRun";
import { skillOwner } from "@/lib/queries/evalQueries";
import { useSkillRunAgent } from "../../useSkillRunAgent";
import { s } from "./styles";

type RunSkillEvalsButtonProps = {
  skillId: string;
  /** Agent picked in the Evals tab; null = the default (latest run's agent, else the first enabled one). */
  pickedAgentId: string | null;
  /** Called once the run is requested (the view switches to ?tab=evals). */
  onStarted: () => void;
};

export function RunSkillEvalsButton({ skillId, pickedAgentId, onStarted }: RunSkillEvalsButtonProps) {
  const t = useTranslations();
  const owner = skillOwner(skillId);
  const runs = useGetOwnerEvalRuns(owner);
  const start = useStartOwnerEvalRun();
  const { agentId } = useSkillRunAgent(skillId, pickedAgentId);
  const running = runs.data?.runs.some((r) => r.status === "running") ?? false;
  const error = start.isError ? evalErrorText(start.error) : null;

  function run() {
    // No agent known yet (list still loading or empty): the server applies the same default rule.
    start.mutate({ owner, agentId: agentId ?? undefined });
    onStarted();
  }

  return (
    <div style={s.headActions}>
      {error && (
        <span role="alert" style={s.headError}>
          {t(`eval.errors.${error.key}`, { field: error.field, message: error.message })}
        </span>
      )}
      <Button icon="Play" disabled={running || start.isPending} onClick={run}>
        {t("skills.detail.runOnEvals")}
      </Button>
    </div>
  );
}
