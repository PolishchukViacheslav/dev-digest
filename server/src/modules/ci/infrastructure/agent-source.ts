import type { CiAgent, CiAgentSource } from '../ports.js';

/** The agent fields the CI export reads (a structural slice of the agents row). */
export interface CiAgentRowLike {
  id: string;
  name: string;
  provider: string;
  model: string;
  systemPrompt: string;
  strategy: string;
  ciFailOn: string;
  version: number;
}

export interface CiLinkedSkillLike {
  skill: { name: string; body: string; enabled: boolean };
  order: number;
}

/** The two reads of `c.agentsRepo` this module needs (R8: structural deps, no import of the agents module). */
export interface CiAgentReads {
  getById(workspaceId: string, id: string): Promise<CiAgentRowLike | undefined>;
  linkedSkills(agentId: string): Promise<CiLinkedSkillLike[]>;
}

export class AgentsCiSource implements CiAgentSource {
  constructor(private readonly reads: CiAgentReads) {}

  async getAgent(workspaceId: string, agentId: string): Promise<CiAgent | null> {
    const a = await this.reads.getById(workspaceId, agentId);
    if (!a) return null;
    return {
      id: a.id,
      name: a.name,
      provider: a.provider,
      model: a.model,
      systemPrompt: a.systemPrompt,
      strategy: a.strategy,
      ciFailOn: a.ciFailOn,
      version: a.version,
    };
  }

  async linkedSkills(agentId: string): Promise<Array<{ name: string; body: string }>> {
    const linked = await this.reads.linkedSkills(agentId);
    return linked
      .filter((l) => l.skill.enabled)
      .sort((x, y) => x.order - y.order)
      .map(({ skill }) => ({ name: skill.name, body: skill.body }));
  }
}
