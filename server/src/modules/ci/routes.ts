/**
 * CI HTTP module (thin: schema -> getContext -> one service call -> status code).
 *
 *   POST /agents/:id/export-ci         200 CiExport (preview | open_pr) · application/zip (zip)
 *   GET  /agents/:id/ci-installations  200 CiInstallation[]
 *   GET  /ci/runs?days&agent&repo&status&source&limit  200 CiRun[] (newest first, ≤ 200)
 *   POST /ci/refresh                   200 CiRefreshResult
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExport, CiExportInput, CiInstallation, CiRefreshResult, CiRun, CiRunStatus } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { RUNS_LIST_MAX } from './constants.js';
import { createCiServices } from './wiring.js';

const RunsQuery = z.object({
  days: z
    .enum(['7', '30', '90'])
    .transform((d) => Number(d) as 7 | 30 | 90)
    .optional(),
  agent: z.string().uuid().optional(),
  repo: z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    .optional(),
  status: CiRunStatus.optional(),
  source: z.enum(['gha']).optional(),
  limit: z.coerce.number().int().min(1).max(RUNS_LIST_MAX).optional(),
});

export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { exportService, refreshService, queryService } = createCiServices(app.container, {
    info: (message, data) => app.log.info(data ?? {}, message),
    warn: (message, data) => app.log.warn(data ?? {}, message),
  });

  app.post(
    '/agents/:id/export-ci',
    // no response schema: the 200 is either CiExport JSON or the zip bytes
    { schema: { params: IdParams, body: CiExportInput } },
    async (req, reply): Promise<CiExport | FastifyReply> => {
      const { workspaceId } = await getContext(app.container, req);
      const input = req.body;
      if (input.action === 'zip') {
        const { zip, fileName } = await exportService.downloadZip(workspaceId, req.params.id, input);
        return reply
          .type('application/zip')
          .header('content-disposition', `attachment; filename="${fileName}"`)
          .send(zip);
      }
      return input.action === 'open_pr'
        ? exportService.install(workspaceId, req.params.id, input)
        : exportService.preview(workspaceId, req.params.id, input);
    },
  );

  app.get(
    '/agents/:id/ci-installations',
    { schema: { params: IdParams, response: { 200: z.array(CiInstallation) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return queryService.getInstallations(workspaceId, req.params.id);
    },
  );

  app.get('/ci/runs', { schema: { querystring: RunsQuery, response: { 200: z.array(CiRun) } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const { agent, ...filter } = req.query;
    return queryService.getRuns(workspaceId, { ...filter, agentId: agent });
  });

  app.post('/ci/refresh', { schema: { response: { 200: CiRefreshResult } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return refreshService.refresh(workspaceId);
  });
}
