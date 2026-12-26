/**
 * Memory HTTP module.
 *
 *   GET    /memory?scope=a,b&kind=a,b&include_stale=&include_archived=&q=  → MemoryList
 *   PATCH  /memory/:id                → MemoryEntry · 422 wide_scope_unconfirmed · 404
 *   DELETE /memory/:id                → archives → MemoryEntry (state archived) · 404
 *   POST   /memory/:id/restore        → MemoryEntry (state active) · 404
 *   POST   /memory/curator/dry-run    → CuratorResult (dry_run true, generated_at); writes nothing
 *   POST   /memory/curator/apply      → CuratorResult (dry_run false) · 409 memory_changed
 */
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CuratorApplyRequest,
  MemoryKind,
  MemoryScope,
  MemoryUpdate,
  type CuratorResult,
  type MemoryEntry,
  type MemoryList,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createMemoryService } from './wiring.js';

/** `a,b` → ['a','b']; missing → []. Query values arrive as strings. */
const csv = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v),
    z.array(item).default([]),
  );

/** `true` / `1` → true; anything else missing → false. */
const flag = z.preprocess((v) => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : v), z.boolean().default(false));

const ListQuery = z.object({
  scope: csv(MemoryScope),
  kind: csv(MemoryKind),
  include_stale: flag,
  include_archived: flag,
  q: z.string().trim().max(200).optional(),
});

export default async function memoryRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createMemoryService(app.container);

  app.get('/memory', { schema: { querystring: ListQuery } }, async (req): Promise<MemoryList> => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, { ...req.query, q: req.query.q || undefined });
  });

  // Registered before `/memory/:id` routes so the literal segments win.
  app.post('/memory/curator/dry-run', async (req): Promise<CuratorResult> => {
    const { workspaceId } = await getContext(app.container, req);
    return service.curatorDryRun(workspaceId);
  });

  app.post(
    '/memory/curator/apply',
    { schema: { body: CuratorApplyRequest } },
    async (req): Promise<CuratorResult> => {
      const { workspaceId, userId } = await getContext(app.container, req);
      return service.curatorApply(workspaceId, userId, req.body);
    },
  );

  app.patch(
    '/memory/:id',
    { schema: { params: IdParams, body: MemoryUpdate } },
    async (req): Promise<MemoryEntry> => {
      const { workspaceId, userId } = await getContext(app.container, req);
      return service.update(workspaceId, userId, req.params.id, req.body);
    },
  );

  app.delete('/memory/:id', { schema: { params: IdParams } }, async (req): Promise<MemoryEntry> => {
    const { workspaceId, userId } = await getContext(app.container, req);
    return service.archive(workspaceId, userId, req.params.id);
  });

  app.post('/memory/:id/restore', { schema: { params: IdParams } }, async (req): Promise<MemoryEntry> => {
    const { workspaceId, userId } = await getContext(app.container, req);
    return service.restore(workspaceId, userId, req.params.id);
  });
}
