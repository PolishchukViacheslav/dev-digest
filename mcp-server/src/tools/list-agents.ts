import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import { guarded, ok } from './result.js';

const DESCRIPTION_CHARS = 160;

const AgentOut = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  model: z.string(),
  enabled: z.boolean(),
});

export const ListAgentsOutput = z.object({ agents: z.array(AgentOut) });

export function registerListAgents(server: McpServer, api: DevDigestApi): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List DevDigest reviewer agents',
      description:
        'List the reviewer agents configured in DevDigest (e.g. Security Reviewer, General Reviewer). ' +
        'Call it first to choose the `agent` for run_agent_on_pr or get_findings. No arguments. ' +
        'Returns each agent: name, id, short description, model, enabled.',
      outputSchema: ListAgentsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('list_agents', async () => {
      const agents = await api.listAgents();
      return ok({
        agents: agents.map((a) => ({
          id: a.id,
          name: a.name,
          description: a.description.length > DESCRIPTION_CHARS ? a.description.slice(0, DESCRIPTION_CHARS - 1) + '…' : a.description,
          model: a.model,
          enabled: a.enabled,
        })),
      });
    }),
  );
}
