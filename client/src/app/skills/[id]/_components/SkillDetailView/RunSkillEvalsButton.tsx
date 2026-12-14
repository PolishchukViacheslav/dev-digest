/* RunSkillEvalsButton — "Run on evals" in the Skill Editor header: starts a suite run of the skill's cases
   with the server's default agent and opens the Evals tab, where progress shows. Disabled while a run of
   this skill is running. */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { evalErrorText } from "@/lib/evalErrors";
import { useGetOwnerEvalRuns } from "@/lib/hooks/useGetOwnerEvalRuns";
import { useStartOwnerEvalRun } from "@/lib/hooks/useStartOwnerEvalRun";
import { skillOwner } from "@/lib/queries/evalQueries";
import { s } from "./styles";

type RunSkillEvalsButtonProps = {
  skillId: string;
  /** Called once the run is requested (the view switches to ?tab=evals). */
  onStarted: () => void;
};

export function RunSkillEvalsButton({ skillId, onStarted }: RunSkillEvalsButtonProps) {
  const t = useTranslations();
  const owner = skillOwner(skillId);
  const runs = useGetOwnerEvalRuns(owner);
  const start = useStartOwnerEvalRun();
  const running = runs.data?.runs.some((r) => r.status === "running") ?? false;
  const error = start.isError ? evalErrorText(start.error) : null;

  function run() {
    start.mutate({ owner });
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
