import type { FastifyPluginAsync } from 'fastify';
import { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExportInput, CiExportInputBody, CiSlug } from '@devdigest/shared';
import { NotFoundError, AppError } from '../../platform/errors.js';
import { getContext } from '../_shared/context.js';
import type { CiServices } from './wiring.js';

declare const ciServices: CiServices; // Injected by Container at runtime

/**
 * CI module routes — export agents to CI, refresh GitHub Actions results, query CI data.
 *
 * Routes:
 * - POST /agents/:id/export-ci — preview, open PR, or download zip
 * - GET /agents/:id/ci-installations — list installations for an agent
 * - GET /ci/runs — list CI runs with filters
 * - POST /ci/refresh — refresh CI runs from GitHub
 */
const ciRoutes: FastifyPluginAsync<{ ciServices: CiServices }> = async (fastify, options) => {
  const { ciServices } = options;

  // Type-safe Fastify instance
  fastify.withTypeProvider<ZodTypeProvider>();

  /**
   * POST /agents/:id/export-ci
   * Preview, install (open PR), or download CI configuration as zip.
   */
  fastify.post<{
    Params: { id: string };
    Body: CiExportInputBody;
  }>(
    '/agents/:id/export-ci',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CiExportInput,
      },
    },
    async (req, reply) => {
      const ctx = await getContext(fastify.container, req);
      const { id } = req.params;
      const input = req.body as any;
      input.agent_id = id;

      try {
        const action = input.action || 'preview';
        switch (action) {
          case 'preview': {
            const result = await ciServices.exportService.preview(ctx.workspaceId, input);
            return reply.send(result);
          }

          case 'open_pr': {
            const result = await ciServices.exportService.install(ctx.workspaceId, input);
            return reply.send({
              installation: result.installation,
              pr_url: result.pr_url,
              files: [], // Not included in install response
            });
          }

          case 'zip': {
            const zip = await ciServices.exportService.downloadZip(ctx.workspaceId, input);
            const fileName = input.agent_id.slice(0, 8);
            return reply
              .type('application/zip')
              .header('content-disposition', `attachment; filename="devdigest-ci-${fileName}.zip"`)
              .send(zip);
          }

          default:
            throw new AppError('invalid_action', 'Invalid action', 400);
        }
      } catch (err) {
        if (err instanceof AppError || err instanceof NotFoundError) {
          throw err;
        }
        throw new AppError('internal', 'Internal server error', 500);
      }
    },
  );

  /**
   * GET /agents/:id/ci-installations
   * Get all CI installations for an agent.
   */
  fastify.get<{
    Params: { id: string };
  }>(
    '/agents/:id/ci-installations',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req, reply) => {
      const ctx = await getContext(fastify.container, req);
      const { id } = req.params;

      const installations = await ciServices.queryService.getInstallations(ctx.workspaceId, id);
      return reply.send(installations);
    },
  );

  /**
   * GET /ci/runs
   * List CI runs with optional filters (days, agent, repo, status, source, limit).
   */
  fastify.get<{
    Querystring: {
      days?: string;
      agent?: string;
      repo?: string;
      status?: string;
      source?: string;
      limit?: string;
    };
  }>(
    '/ci/runs',
    {
      schema: {
        querystring: z.object({
          days: z.enum(['7', '30', '90']).optional(),
          agent: z.string().uuid().optional(),
          repo: z.string().optional(),
          status: z.string().optional(),
          source: z.string().optional(),
          limit: z.string().transform((v) => parseInt(v, 10)).optional(),
        }),
      },
    },
    async (req, reply) => {
      const ctx = await getContext(fastify.container, req);
      const { days, agent, repo, status, source, limit } = req.query;

      const runs = await ciServices.queryService.getRuns(ctx.workspaceId, {
        days: days ? (parseInt(days, 10) as 7 | 30 | 90) : undefined,
        agent,
        repo,
        status,
        source,
        limit: limit ? Math.min(limit as unknown as number, 200) : 200,
      });

      return reply.send(runs);
    },
  );

  /**
   * POST /ci/refresh
   * Refresh CI runs from GitHub (list completed actions, download artifacts, ingest).
   * Returns counts and degradation status.
   */
  fastify.post<{}>(
    '/ci/refresh',
    {},
    async (req, reply) => {
      const ctx = await getContext(fastify.container, req);

      const result = await ciServices.refreshService.refresh(ctx.workspaceId);
      return reply.send(result);
    },
  );
};

export default ciRoutes;
