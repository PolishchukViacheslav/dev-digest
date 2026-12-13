import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { DocAttachments } from "@devdigest/shared";
import { docAttachmentQueries } from "./docAttachmentQueries";
import { projectContextQueries } from "./projectContextQueries";

/** The whole ordered list, plus the repo its paths are checked against (validation only, never stored). */
export type SetDocAttachmentsInput = { repoId: string; paths: string[] };

type Target = {
  /** URL segment: `agents` or `skills`. */
  resource: "agents" | "skills";
  id: string;
  key: readonly unknown[];
};

/** "Used by" counts on the document list and an agent's inherited documents both change. */
const invalidateDependents = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: projectContextQueries.lists() }),
    client.invalidateQueries({ queryKey: docAttachmentQueries.inherited() }),
  ]);

function setAttachments({ resource, id, key }: Target) {
  const mutationKey = [...key, "set"] as const;
  return mutationOptions({
    mutationKey,
    // The failure (a 422 naming each rejected path, or any other error) is shown inline by the picker.
    meta: { inlineError: true },
    // Each PUT replaces the whole list, so run them one at a time, in the order of the clicks.
    scope: { id: mutationKey.join(":") },
    mutationFn: ({ repoId, paths }: SetDocAttachmentsInput) =>
      api.put<DocAttachments>(`/${resource}/${id}/context-docs`, { repo_id: repoId, paths }),
    // Optimistic: the list reorders at once, and the next change is built on this one.
    onMutate: async ({ paths }, { client }) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<DocAttachments>(key, { paths });
    },
    // A rejected list is not stored: re-read the last saved one.
    onError: (_err, _vars, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: key }),
    onSuccess: (saved, _vars, _onMutateResult, { client }) => {
      // A queued change already shows its optimistic value; the last response replaces it.
      // (A queued mutation's onMutate runs before this one settles — see client/INSIGHTS.md.)
      if (client.isMutating({ mutationKey }) <= 1) client.setQueryData(key, saved);
      return invalidateDependents(client);
    },
  });
}

export const docAttachmentMutations = {
  /** Replace an agent's attached documents with `paths`, in that order (attach, detach and reorder). */
  setAgent: (agentId: string) =>
    setAttachments({
      resource: "agents",
      id: agentId,
      key: docAttachmentQueries.agent(agentId).queryKey,
    }),
  /** Replace a skill's attached documents with `paths`, in that order. */
  setSkill: (skillId: string) =>
    setAttachments({
      resource: "skills",
      id: skillId,
      key: docAttachmentQueries.skill(skillId).queryKey,
    }),
};
