import type { Skill, SkillSource, SkillStats, SkillType, SkillVersion } from '@devdigest/shared';

/** Fields for a new skill; version 1 is recorded with it. */
export interface NewSkill {
  workspaceId: string;
  name: string;
  description: string;
  type: SkillType;
  source: SkillSource;
  body: string;
  enabled?: boolean;
  evidenceFiles?: string[];
}

export interface SkillPatch {
  name?: string;
  description?: string;
  type?: SkillType;
  source?: SkillSource;
  body?: string;
  enabled?: boolean;
  evidenceFiles?: string[];
  /** Stored on the new skill_versions row when the body changes. */
  message?: string | null;
}

/**
 * Persistence port for skills and their body versions. Every skill read is
 * scoped by workspaceId; version/stats reads take an id the caller has
 * already checked against the workspace.
 */
export interface SkillStore {
  list(workspaceId: string): Promise<Skill[]>;
  getById(workspaceId: string, id: string): Promise<Skill | undefined>;
  insert(input: NewSkill): Promise<Skill>;
  /** Body change → version + 1 and a new skill_versions row. */
  update(workspaceId: string, id: string, patch: SkillPatch): Promise<Skill | undefined>;
  remove(workspaceId: string, id: string): Promise<boolean>;
  listVersions(skillId: string): Promise<SkillVersion[]>;
  getVersionBody(skillId: string, version: number): Promise<string | undefined>;
  stats(skillId: string): Promise<SkillStats>;
}
