import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  AgentAttachmentContext,
  AttachmentStore,
  ProjectContextRepo,
  RepoLookup,
  UsageReader,
} from './ports.js';

export class DrizzleRepoLookup implements RepoLookup {
  constructor(private readonly db: Db) {}

  async findRepo(workspaceId: string, repoId: string): Promise<ProjectContextRepo | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }
}

/** Attached-document columns of `agents` / `skills`, plus the agent–skill links. */
export class DrizzleAttachmentStore implements AttachmentStore {
  constructor(private readonly db: Db) {}

  async getAgentPaths(workspaceId: string, agentId: string): Promise<string[] | undefined> {
    const [row] = await this.db
      .select({ paths: t.agents.attachedDocPaths })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return row?.paths;
  }

  async setAgentPaths(workspaceId: string, agentId: string, paths: readonly string[]): Promise<boolean> {
    const rows = await this.db
      .update(t.agents)
      .set({ attachedDocPaths: [...paths] })
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .returning({ id: t.agents.id });
    return rows.length > 0;
  }

  async getSkillPaths(workspaceId: string, skillId: string): Promise<string[] | undefined> {
    const [row] = await this.db
      .select({ paths: t.skills.attachedDocPaths })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)));
    return row?.paths;
  }

  async setSkillPaths(workspaceId: string, skillId: string, paths: readonly string[]): Promise<boolean> {
    const rows = await this.db
      .update(t.skills)
      .set({ attachedDocPaths: [...paths] })
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  async agentContext(workspaceId: string, agentId: string): Promise<AgentAttachmentContext | undefined> {
    const paths = await this.getAgentPaths(workspaceId, agentId);
    if (!paths) return undefined;
    const rows = await this.db
      .select({
        id: t.skills.id,
        name: t.skills.name,
        enabled: t.skills.enabled,
        paths: t.skills.attachedDocPaths,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .where(and(eq(t.agentSkills.agentId, agentId), eq(t.skills.workspaceId, workspaceId)))
      .orderBy(asc(t.agentSkills.order));
    return { paths, skills: rows };
  }

  async usageSnapshot(workspaceId: string): ReturnType<UsageReader['snapshot']> {
    const [agents, skills, links] = await Promise.all([
      this.db
        .select({ id: t.agents.id, paths: t.agents.attachedDocPaths })
        .from(t.agents)
        .where(eq(t.agents.workspaceId, workspaceId)),
      this.db
        .select({ id: t.skills.id, enabled: t.skills.enabled, paths: t.skills.attachedDocPaths })
        .from(t.skills)
        .where(eq(t.skills.workspaceId, workspaceId)),
      this.db
        .select({ agentId: t.agentSkills.agentId, skillId: t.agentSkills.skillId })
        .from(t.agentSkills)
        .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
        .where(eq(t.agents.workspaceId, workspaceId)),
    ]);
    return { agents, skills, links };
  }
}
