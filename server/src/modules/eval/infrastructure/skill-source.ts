// server/src/modules/eval/infrastructure/skill-source.ts — EvalSkillSource over the skills store (R8: structural deps).
import type { EvalSkill, EvalSkillSource } from '../ports.js';

/** The one read of `c.skillStore` this module needs. */
export interface SkillReads {
  getById(
    workspaceId: string,
    id: string,
  ): Promise<{ id: string; name: string; version: number; type: string; body: string; enabled: boolean } | undefined>;
}

export class SkillsEvalSource implements EvalSkillSource {
  constructor(private readonly reads: SkillReads) {}

  async get(workspaceId: string, skillId: string): Promise<EvalSkill | null> {
    const s = await this.reads.getById(workspaceId, skillId);
    return s ? { id: s.id, name: s.name, version: s.version, type: s.type, body: s.body, enabled: s.enabled } : null;
  }
}
