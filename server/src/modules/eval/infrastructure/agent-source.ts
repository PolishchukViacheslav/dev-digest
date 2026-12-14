// server/src/modules/eval/infrastructure/agent-source.ts — EvalAgentSource over the agents repository (R8: structural deps).
import type { Provider, ReviewStrategy } from '@devdigest/shared';
import type { EvalAgentConfig, EvalAgentSource, EvalAgentSummary } from '../ports.js';

export interface AgentRowLike {
  id: string;
  name: string;
  model: string;
  enabled: boolean;
  version: number;
  provider: Provider;
  systemPrompt: string;
  strategy: ReviewStrategy;
}

export interface LinkedSkillLike {
  skill: { id: string; name: string; version: number; type: string; body: string; enabled: boolean };
  order: number;
}

/** The three reads of `c.agentsRepo` this module needs. */
export interface AgentReads {
  getById(workspaceId: string, id: string): Promise<AgentRowLike | undefined>;
  list(workspaceId: string): Promise<AgentRowLike[]>;
  linkedSkills(agentId: string): Promise<LinkedSkillLike[]>;
}

function toSummary(a: AgentRowLike): EvalAgentSummary {
  return { id: a.id, name: a.name, model: a.model, enabled: a.enabled };
}

export class AgentsEvalSource implements EvalAgentSource {
  constructor(private readonly reads: AgentReads) {}

  async get(workspaceId: string, agentId: string): Promise<EvalAgentSummary | null> {
    const a = await this.reads.getById(workspaceId, agentId);
    return a ? toSummary(a) : null;
  }

  async getConfig(workspaceId: string, agentId: string): Promise<EvalAgentConfig | null> {
    const a = await this.reads.getById(workspaceId, agentId);
    if (!a) return null;
    const linked = await this.reads.linkedSkills(a.id);
    const skills = linked
      .filter((l) => l.skill.enabled)
      .sort((x, y) => x.order - y.order)
      .map(({ skill }) => ({
        id: skill.id,
        name: skill.name,
        version: skill.version,
        type: skill.type,
        body: skill.body,
      }));
    return {
      ...toSummary(a),
      version: a.version,
      provider: a.provider,
      systemPrompt: a.systemPrompt,
      strategy: a.strategy,
      skills,
    };
  }

  async list(workspaceId: string): Promise<EvalAgentSummary[]> {
    return (await this.reads.list(workspaceId)).map(toSummary);
  }
}
