import { CiAgentSource } from '../ports.js';

/**
 * Agent source that wraps the existing agents repository and skills module.
 * Provides a structural interface over c.agentsRepo to load agents and their enabled skills.
 */
export class StructuralAgentSource implements CiAgentSource {
  constructor(
    private agentsRepo: any, // IAgentRepository
    private skillsModule: any, // SkillsModule or similar
  ) {}

  async getAgent(
    workspaceId: string,
    agentId: string,
  ): Promise<{
    id: string;
    name: string;
    provider: string;
    model: string;
    systemPrompt: string;
    ciFailOn: string;
    version: number;
  } | null> {
    try {
      const agent = await this.agentsRepo.getById(workspaceId, agentId);
      if (!agent) return null;

      return {
        id: agent.id,
        name: agent.name,
        provider: agent.provider,
        model: agent.model,
        systemPrompt: agent.system_prompt,
        ciFailOn: agent.ci_fail_on || 'critical',
        version: agent.version || 1,
      };
    } catch {
      return null;
    }
  }

  async linkedSkills(agentId: string): Promise<
    Array<{
      slug: string;
      name: string;
      body: string;
    }>
  > {
    try {
      // Get linked skills through the structural interface
      // This calls the skills module with the agent id
      const skills = await this.skillsModule.getLinkedSkills(agentId);

      return (skills || [])
        .filter((s: any) => s.enabled)
        .map((s: any) => ({
          slug: s.slug || s.name?.toLowerCase().replace(/\s+/g, '-'),
          name: s.name,
          body: s.body,
        }));
    } catch {
      return [];
    }
  }
}
