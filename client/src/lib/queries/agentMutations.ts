/* agentMutations — create, update and delete reviewer agents. Cache rules live here; UI
   reactions (toast, navigation) go in the mutate() callbacks at the call site. */
import { mutationOptions } from "@tanstack/react-query";
import type { Agent, Provider, ReviewStrategy } from "@devdigest/shared";
import { api, apiPath } from "../api";
import { agentQueries } from "./agentQueries";

/** Body of POST /agents. */
export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  enabled?: boolean;
}

/** Body of PUT /agents/:id: the fields to change. */
export type AgentPatch = Partial<
  Pick<
    Agent,
    | "name"
    | "description"
    | "provider"
    | "model"
    | "system_prompt"
    | "output_schema"
    | "strategy"
    | "ci_fail_on"
    | "repo_intel"
    | "enabled"
  >
>;

export const agentMutations = {
  create: () =>
    mutationOptions({
      mutationFn: (input: CreateAgentInput) => api.post<Agent>("/agents", input),
      onSuccess: (_agent, _input, _onMutateResult, { client }) =>
        client.invalidateQueries({ queryKey: agentQueries.lists() }),
    }),

  update: () =>
    mutationOptions({
      mutationFn: ({ agentId, patch }: { agentId: string; patch: AgentPatch }) =>
        api.put<Agent>(apiPath`/agents/${agentId}`, patch),
      // The response is the saved agent: write the detail, refetch only the list (invalidating
      // `all()` would refetch the detail that was just written).
      onSuccess: (agent, _vars, _onMutateResult, { client }) => {
        client.setQueryData(agentQueries.detail(agent.id).queryKey, agent);
        return client.invalidateQueries({ queryKey: agentQueries.lists() });
      },
    }),

  remove: () =>
    mutationOptions({
      mutationFn: ({ agentId }: { agentId: string }) => api.del<{ ok: boolean }>(apiPath`/agents/${agentId}`),
      onSuccess: (_data, { agentId }, _onMutateResult, { client }) => {
        client.removeQueries({ queryKey: agentQueries.detail(agentId).queryKey });
        return client.invalidateQueries({ queryKey: agentQueries.lists() });
      },
    }),
};
