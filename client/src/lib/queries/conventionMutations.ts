/* conventionMutations — run an extraction, decide/reword a candidate, save the skill.
   Cache rules live here; toasts go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type {
  ConventionCandidate,
  ConventionList,
  ConventionPatch,
  ConventionSkillInput,
  Skill,
} from "@devdigest/shared";
import { api, apiPath } from "../api";
import { conventionQueries } from "./conventionQueries";
import { skillQueries } from "./skillQueries";

export const conventionMutations = {
  /** One extraction run; the response is the fresh list (plus scan stats). */
  extract: (repoId: string) =>
    mutationOptions({
      mutationKey: [...conventionQueries.all(), "extract", repoId] as const,
      mutationFn: () => api.post<ConventionList>(apiPath`/repos/${repoId}/conventions/extract`),
      onSuccess: (list, _vars, _onMutateResult, { client }) => {
        client.setQueryData(conventionQueries.list(repoId).queryKey, list);
      },
    }),

  update: (repoId: string) =>
    mutationOptions({
      mutationFn: ({ id, patch }: { id: string; patch: ConventionPatch }) =>
        api.patch<ConventionCandidate>(apiPath`/conventions/${id}`, patch),
      onSuccess: (updated, _vars, _onMutateResult, { client }) => {
        client.setQueryData(conventionQueries.list(repoId).queryKey, (prev) =>
          prev
            ? { ...prev, candidates: prev.candidates.map((c) => (c.id === updated.id ? updated : c)) }
            : prev,
        );
      },
    }),

  createSkill: (repoId: string) =>
    mutationOptions({
      mutationFn: (input: ConventionSkillInput) =>
        api.post<Skill>(apiPath`/repos/${repoId}/conventions/skill`, input),
      onSuccess: (skill, _vars, _onMutateResult, { client }) => {
        client.setQueryData(skillQueries.detail(skill.id).queryKey, skill);
        return client.invalidateQueries({ queryKey: skillQueries.lists() });
      },
    }),
};
