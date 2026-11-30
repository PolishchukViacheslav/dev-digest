/* skillMutations — skill writes and the agent ↔ skill links. Cache rules live here;
   UI reactions (toast, navigation) go in the mutate() callbacks at the call site. */
import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { AgentSkillLink, Skill, SkillImportPreview, SkillSource, SkillType } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { skillQueries } from "./skillQueries";

/** Body of POST /skills. */
export interface SkillCreateInput {
  name: string;
  description?: string;
  type?: SkillType;
  source?: SkillSource;
  body: string;
  enabled?: boolean;
}

/** Body of PUT /skills/:id. A changed `body` creates a new version (`version_message` labels it). */
export type SkillPatch = Partial<
  Pick<Skill, "name" | "description" | "type" | "source" | "body" | "enabled">
> & {
  version_message?: string;
};

/** Bytes per `String.fromCharCode` call, below the engine's argument-count limit. */
const BASE64_CHUNK = 0x8000;

/** File contents as plain base64 (no `data:` prefix), the shape POST /skills/import expects. */
async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

/** A saved skill (update or restore): the detail is the response; the list, history and stats refetch. */
function syncSavedSkill(client: QueryClient, skill: Skill) {
  client.setQueryData(skillQueries.detail(skill.id).queryKey, skill);
  return Promise.all([
    client.invalidateQueries({ queryKey: skillQueries.lists() }),
    client.invalidateQueries({ queryKey: skillQueries.versions(skill.id).queryKey }),
    client.invalidateQueries({ queryKey: skillQueries.stats(skill.id).queryKey }),
  ]);
}

/** The links the server stores for an ordered id list (order = index). */
function toLinks(agentId: string, skillIds: string[]): AgentSkillLink[] {
  return skillIds.map((skillId, order) => ({ agent_id: agentId, skill_id: skillId, order }));
}

export const skillMutations = {
  create: () =>
    mutationOptions({
      mutationFn: (input: SkillCreateInput) => api.post<Skill>("/skills", input),
      onSuccess: (skill, _vars, _onMutateResult, { client }) => {
        client.setQueryData(skillQueries.detail(skill.id).queryKey, skill);
        return client.invalidateQueries({ queryKey: skillQueries.lists() });
      },
    }),

  update: () =>
    mutationOptions({
      mutationFn: ({ skillId, patch }: { skillId: string; patch: SkillPatch }) =>
        api.put<Skill>(apiPath`/skills/${skillId}`, patch),
      onSuccess: (skill, _vars, _onMutateResult, { client }) => syncSavedSkill(client, skill),
    }),

  delete: () =>
    mutationOptions({
      mutationFn: ({ skillId }: { skillId: string }) => api.del<{ ok: boolean }>(apiPath`/skills/${skillId}`),
      onSuccess: (_data, { skillId }, _onMutateResult, { client }) => {
        client.removeQueries({ queryKey: skillQueries.detail(skillId).queryKey });
        client.removeQueries({ queryKey: skillQueries.versions(skillId).queryKey });
        client.removeQueries({ queryKey: skillQueries.stats(skillId).queryKey });
        // Deleting a skill unlinks it from every agent (FK cascade).
        return Promise.all([
          client.invalidateQueries({ queryKey: skillQueries.lists() }),
          client.invalidateQueries({ queryKey: skillQueries.agentLinkLists() }),
        ]);
      },
    }),

  /** Restore an old body: the server saves it as a new version. */
  restore: () =>
    mutationOptions({
      mutationFn: ({ skillId, version }: { skillId: string; version: number }) =>
        api.post<Skill>(apiPath`/skills/${skillId}/restore`, { version }),
      onSuccess: (skill, _vars, _onMutateResult, { client }) => syncSavedSkill(client, skill),
    }),

  /** Parse an uploaded .md/.zip into a draft skill. Saves nothing: the caller creates the skill. */
  previewImport: () =>
    mutationOptions({
      // The import drawer shows the failure inline; skip the global error toast.
      meta: { inlineError: true },
      mutationFn: async ({ file }: { file: File }) =>
        api.post<SkillImportPreview>("/skills/import", {
          filename: file.name,
          content_base64: await fileToBase64(file),
        }),
    }),

  /** Replace an agent's linked skills with `skillIds`, in that order (link, unlink and reorder). */
  setAgentSkills: (agentId: string) => {
    const linksKey = skillQueries.agentLinks(agentId).queryKey;
    const mutationKey = [...linksKey, "set"] as const;
    return mutationOptions({
      mutationKey,
      // Each POST replaces the whole set, so run them one at a time, in the order of the clicks.
      scope: { id: mutationKey.join(":") },
      mutationFn: ({ skillIds }: { skillIds: string[] }) =>
        api.post<AgentSkillLink[]>(apiPath`/agents/${agentId}/skills`, { skill_ids: skillIds }),
      // Optimistic: the list reorders at once, and the next change is built on this one.
      onMutate: async ({ skillIds }, { client }) => {
        await client.cancelQueries({ queryKey: linksKey });
        client.setQueryData(linksKey, toLinks(agentId, skillIds));
      },
      onError: (_err, _vars, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: linksKey }),
      onSuccess: (links, _vars, _onMutateResult, { client }) => {
        // A queued change already shows its optimistic value; the last response replaces it.
        // (A queued mutation's onMutate runs before this one settles — see client/INSIGHTS.md.)
        if (client.isMutating({ mutationKey }) <= 1) client.setQueryData(linksKey, links);
        // "Used by" counts change.
        return client.invalidateQueries({ queryKey: skillQueries.statsAll() });
      },
    });
  },
};
