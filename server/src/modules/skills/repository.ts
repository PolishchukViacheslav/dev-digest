import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Skill, SkillStats, SkillVersion } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { NewSkill, SkillPatch, SkillStore } from './ports.js';
import { toSkill, toSkillVersion } from './mapper.js';

/**
 * Drizzle store for `skills` + `skill_versions` (reads `agent_skills`,
 * `reviews` and `findings` for stats). Returns DTOs only.
 */
export class DrizzleSkillStore implements SkillStore {
  constructor(private readonly db: Db) {}

  async list(workspaceId: string): Promise<Skill[]> {
    const rows = await this.db
      .select()
      .from(t.skills)
      .where(eq(t.skills.workspaceId, workspaceId))
      .orderBy(t.skills.name);
    return rows.map(toSkill);
  }

  async getById(workspaceId: string, id: string): Promise<Skill | undefined> {
    const [row] = await this.db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
    return row && toSkill(row);
  }

  async remove(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  /** Insert the skill and its version 1 atomically. */
  async insert(values: NewSkill): Promise<Skill> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(t.skills)
        .values({
          workspaceId: values.workspaceId,
          name: values.name,
          description: values.description,
          type: values.type,
          source: values.source,
          body: values.body,
          enabled: values.enabled ?? true,
          version: 1,
          evidenceFiles: values.evidenceFiles ?? null,
        })
        .returning();
      await tx.insert(t.skillVersions).values({ skillId: row!.id, version: 1, body: row!.body, message: null });
      return toSkill(row!);
    });
  }

  /** Update; a changed body bumps the version and records it, in one transaction. */
  async update(workspaceId: string, id: string, patch: SkillPatch): Promise<Skill | undefined> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(t.skills)
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
      if (!existing) return undefined;

      const bodyChanged = patch.body !== undefined && patch.body !== existing.body;
      const nextVersion = bodyChanged ? existing.version + 1 : existing.version;

      const [row] = await tx
        .update(t.skills)
        .set({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.type !== undefined ? { type: patch.type } : {}),
          ...(patch.source !== undefined ? { source: patch.source } : {}),
          ...(patch.body !== undefined ? { body: patch.body } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.evidenceFiles !== undefined ? { evidenceFiles: patch.evidenceFiles } : {}),
          ...(bodyChanged ? { version: nextVersion } : {}),
        })
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
        .returning();

      if (bodyChanged && row) {
        await tx.insert(t.skillVersions).values({
          skillId: row.id,
          version: nextVersion,
          body: row.body,
          message: patch.message ?? null,
        });
      }
      return row && toSkill(row);
    });
  }

  async listVersions(skillId: string): Promise<SkillVersion[]> {
    const rows = await this.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId))
      .orderBy(desc(t.skillVersions.version));
    return rows.map(toSkillVersion);
  }

  async getVersionBody(skillId: string, version: number): Promise<string | undefined> {
    const [row] = await this.db
      .select({ body: t.skillVersions.body })
      .from(t.skillVersions)
      .where(and(eq(t.skillVersions.skillId, skillId), eq(t.skillVersions.version, version)));
    return row?.body;
  }

  async stats(skillId: string): Promise<SkillStats> {
    const agentRows = await this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .where(eq(t.agentSkills.skillId, skillId));

    const [versionCountRow] = await this.db
      .select({ cnt: count() })
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId));

    // Findings from the last 30 days by agents this skill is linked to.
    const categoryRows = await this.db
      .select({ category: t.findings.category, cnt: count() })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .innerJoin(
        t.agentSkills,
        and(eq(t.agentSkills.agentId, t.reviews.agentId), eq(t.agentSkills.skillId, skillId)),
      )
      .where(sql`${t.reviews.createdAt} >= now() - interval '30 days'`)
      .groupBy(t.findings.category);

    const findingsByCategory: Record<string, number> = {};
    let findingsLast30d = 0;
    for (const row of categoryRows) {
      const n = Number(row.cnt);
      findingsByCategory[row.category] = n;
      findingsLast30d += n;
    }

    return {
      used_by_count: agentRows.length,
      agents: agentRows,
      version_count: Number(versionCountRow?.cnt ?? 0),
      findings_by_category: findingsByCategory,
      findings_last_30d: findingsLast30d,
    };
  }
}
