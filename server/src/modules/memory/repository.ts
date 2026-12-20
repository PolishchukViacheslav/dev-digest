import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { MemoryEntry, MemoryEvent } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { CURATOR_REASON_PREFIX } from './constants.js';
import { toMemoryEntry, toMemoryInsert, toMemoryUpdateSet } from './mapper.js';
import type { CuratorPlan, MemoryPatch, MemoryStore, NewMemory } from './ports.js';

/** Anything that can run the queries below: the Db handle or a transaction on it. */
type Exec = Pick<Db, 'select' | 'insert' | 'update'>;

/** Appends one event to the jsonb `history` array. */
const appendEvent = (event: MemoryEvent) =>
  sql`coalesce(${t.memory.history}, '[]'::jsonb) || ${JSON.stringify([event])}::jsonb`;

/** Drizzle store of the memory module. Every query is workspace-scoped; it returns MemoryEntry, never rows (R4). */
export class DrizzleMemoryStore implements MemoryStore {
  constructor(private readonly db: Db) {}

  private select(exec: Exec = this.db) {
    return exec
      .select({ row: t.memory, repoFullName: t.repos.fullName })
      .from(t.memory)
      .leftJoin(t.repos, eq(t.repos.id, t.memory.repoId));
  }

  private async byIds(exec: Exec, workspaceId: string, ids: string[]): Promise<MemoryEntry[]> {
    if (ids.length === 0) return [];
    const rows = await this.select(exec).where(
      and(eq(t.memory.workspaceId, workspaceId), inArray(t.memory.id, ids)),
    );
    return rows.map((r) => toMemoryEntry(r.row, r.repoFullName));
  }

  private async insertWith(exec: Exec, entry: NewMemory): Promise<MemoryEntry> {
    const [row] = await exec.insert(t.memory).values(toMemoryInsert(entry)).returning({ id: t.memory.id });
    if (!row) throw new Error('memory insert returned no row');
    const [stored] = await this.byIds(exec, entry.workspaceId, [row.id]);
    if (!stored) throw new Error('memory entry vanished after insert');
    return stored;
  }

  private archiveWith(exec: Exec, workspaceId: string, ids: string[], event: MemoryEvent): Promise<MemoryEntry[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return exec
      .update(t.memory)
      .set({ state: 'archived', updatedAt: new Date(event.at), history: appendEvent(event) })
      .where(
        and(eq(t.memory.workspaceId, workspaceId), inArray(t.memory.id, ids), eq(t.memory.state, 'active')),
      )
      .returning({ id: t.memory.id })
      .then((archived) => this.byIds(exec, workspaceId, archived.map((r) => r.id)));
  }

  insert(entry: NewMemory): Promise<MemoryEntry> {
    return this.insertWith(this.db, entry);
  }

  async findActiveByFinding(workspaceId: string, findingId: string): Promise<MemoryEntry | undefined> {
    const [r] = await this.select().where(
      and(
        eq(t.memory.workspaceId, workspaceId),
        eq(t.memory.findingId, findingId),
        eq(t.memory.state, 'active'),
      ),
    );
    return r && toMemoryEntry(r.row, r.repoFullName);
  }

  async list(workspaceId: string, opts: { includeArchived: boolean }): Promise<MemoryEntry[]> {
    const rows = await this.select().where(
      and(
        eq(t.memory.workspaceId, workspaceId),
        opts.includeArchived ? undefined : eq(t.memory.state, 'active'),
      ),
    );
    return rows.map((r) => toMemoryEntry(r.row, r.repoFullName));
  }

  async listActiveCovering(workspaceId: string, repoId: string): Promise<MemoryEntry[]> {
    const rows = await this.select().where(
      and(
        eq(t.memory.workspaceId, workspaceId),
        eq(t.memory.state, 'active'),
        or(inArray(t.memory.scope, ['global', 'team']), eq(t.memory.repoId, repoId)),
      ),
    );
    return rows.map((r) => toMemoryEntry(r.row, r.repoFullName));
  }

  async getById(workspaceId: string, id: string): Promise<MemoryEntry | undefined> {
    const [entry] = await this.byIds(this.db, workspaceId, [id]);
    return entry;
  }

  async update(
    workspaceId: string,
    id: string,
    patch: MemoryPatch,
    event: MemoryEvent,
  ): Promise<MemoryEntry | undefined> {
    const updated = await this.db
      .update(t.memory)
      .set({ ...toMemoryUpdateSet(patch, new Date(event.at)), history: appendEvent(event) })
      .where(and(eq(t.memory.workspaceId, workspaceId), eq(t.memory.id, id)))
      .returning({ id: t.memory.id });
    const [first] = updated;
    return first ? (await this.byIds(this.db, workspaceId, [first.id]))[0] : undefined;
  }

  archive(workspaceId: string, ids: string[], event: MemoryEvent): Promise<MemoryEntry[]> {
    return this.archiveWith(this.db, workspaceId, ids, event);
  }

  async restore(workspaceId: string, id: string, event: MemoryEvent): Promise<MemoryEntry | undefined> {
    const restored = await this.db
      .update(t.memory)
      .set({ state: 'active', updatedAt: new Date(event.at), history: appendEvent(event) })
      .where(
        and(eq(t.memory.workspaceId, workspaceId), eq(t.memory.id, id), eq(t.memory.state, 'archived')),
      )
      .returning({ id: t.memory.id });
    const [first] = restored;
    return first ? (await this.byIds(this.db, workspaceId, [first.id]))[0] : undefined;
  }

  async markUsed(workspaceId: string, ids: string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await this.db
      .update(t.memory)
      .set({ lastUsedAt: at })
      .where(and(eq(t.memory.workspaceId, workspaceId), inArray(t.memory.id, ids)));
  }

  async applyCurator(workspaceId: string, plan: CuratorPlan): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const step of plan.steps) {
        if (step.insert) await this.insertWith(tx, step.insert);
        await this.archiveWith(tx, workspaceId, step.archive.ids, step.archive.event);
      }
    });
  }

  async lastCuratedAt(workspaceId: string): Promise<string | null> {
    const rows = await this.db.execute<{ at: string | null }>(sql`
      select max(e.value ->> 'at') as at
      from ${t.memory} m, jsonb_array_elements(m.history) as e(value)
      where m.workspace_id = ${workspaceId}
        and (e.value ->> 'reason') like ${`${CURATOR_REASON_PREFIX}%`}
    `);
    const at = rows[0]?.at;
    if (!at) return null;
    const parsed = new Date(at);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
}
