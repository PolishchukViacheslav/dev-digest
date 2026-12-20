import { MemoryEvent, MemorySource, type MemoryEntry } from '@devdigest/shared';
import type * as t from '../../db/schema.js';
import type { MemoryPatch, NewMemory } from './ports.js';

export type MemoryRow = typeof t.memory.$inferSelect;
export type MemoryInsert = typeof t.memory.$inferInsert;

/** Confidence of rows stored before it was recorded. */
const UNKNOWN_CONFIDENCE = 0.5;

/**
 * Row (+ joined repository name) → MemoryEntry. The jsonb columns are parsed defensively:
 * rows stored before provenance and history existed hold `{ pr, context }` sources and no events.
 */
export function toMemoryEntry(row: MemoryRow, repoFullName: string | null): MemoryEntry {
  const sources = MemorySource.array().safeParse(row.sources ?? []);
  const history = MemoryEvent.array().safeParse(row.history ?? []);
  return {
    id: row.id,
    content: row.content,
    scope: row.scope,
    kind: row.kind,
    confidence: row.confidence ?? UNKNOWN_CONFIDENCE,
    sources: sources.success ? sources.data : [],
    repo_id: row.repoId,
    repo_full_name: repoFullName,
    state: row.state,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    last_used_at: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    history: history.success ? history.data : [],
  };
}

export function toMemoryInsert(entry: NewMemory): MemoryInsert {
  return {
    ...(entry.id ? { id: entry.id } : {}),
    workspaceId: entry.workspaceId,
    repoId: entry.repoId,
    scope: entry.scope,
    kind: entry.kind,
    content: entry.content,
    confidence: entry.confidence,
    sources: entry.sources,
    findingId: entry.findingId,
    history: entry.history,
    state: 'active',
  };
}

export function toMemoryUpdateSet(patch: MemoryPatch, at: Date): Partial<MemoryInsert> {
  return {
    ...(patch.content !== undefined ? { content: patch.content } : {}),
    ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
    ...(patch.scope !== undefined ? { scope: patch.scope } : {}),
    ...(patch.confidence !== undefined ? { confidence: patch.confidence } : {}),
    ...(patch.repoId !== undefined ? { repoId: patch.repoId } : {}),
    updatedAt: at,
  };
}
