/**
 * Eval HTTP module (thin: schema -> getContext -> one service call -> status code).
 *
 *   GET    /findings/:id/eval-case-preview          200 EvalCasePreview
 *   POST   /findings/:id/eval-case                  201 EvalCase
 *   GET    /agents/:id/eval-cases                   200 EvalCaseSummary[]
 *   GET    /agents/:id/eval-cases/:caseId           200 EvalCase
 *   PATCH  /agents/:id/eval-cases/:caseId           200 EvalCase
 *   DELETE /agents/:id/eval-cases/:caseId           204
 *   POST   /agents/:id/eval-runs                    202 EvalRunSummary (rate limited)
 *   GET    /agents/:id/eval-runs                    200 EvalRunList
 *   GET    /agents/:id/eval-runs/compare?base&head  200 EvalRunComparison
 *   GET    /agents/:id/eval-runs/:runId             200 EvalRunDetail
 *   GET    /eval/dashboard                          200 EvalDashboard
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCase,
  EvalCaseCreate,
  EvalCasePatch,
  EvalCasePreview,
  EvalCaseSummary,
  EvalDashboard,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunList,
  EvalRunSummary,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createEvalServices } from './wiring.js';

const CaseParams = z.object({ id: z.string().uuid(), caseId: z.string().uuid() });
const RunParams = z.object({ id: z.string().uuid(), runId: z.string().uuid() });
const CompareQuery = z.object({ base: z.string().uuid(), head: z.string().uuid() });

export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { cases, reports, runs } = createEvalServices(app.container, app.log);

  app.get(
    '/findings/:id/eval-case-preview',
    { schema: { params: IdParams, response: { 200: EvalCasePreview } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.preview(workspaceId, req.params.id);
    },
  );

  app.post(
    '/findings/:id/eval-case',
    { schema: { params: IdParams, body: EvalCaseCreate, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const created = await cases.create(workspaceId, req.params.id, req.body);
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: z.array(EvalCaseSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.list(workspaceId, req.params.id);
    },
  );

  app.get(
    '/agents/:id/eval-cases/:caseId',
    { schema: { params: CaseParams, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.get(workspaceId, req.params.id, req.params.caseId);
    },
  );

  app.patch(
    '/agents/:id/eval-cases/:caseId',
    { schema: { params: CaseParams, body: EvalCasePatch, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.update(workspaceId, req.params.id, req.params.caseId, req.body);
    },
  );

  app.delete('/agents/:id/eval-cases/:caseId', { schema: { params: CaseParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    await cases.remove(workspaceId, req.params.id, req.params.caseId);
    return reply.code(204).send();
  });

  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, response: { 202: EvalRunSummary } },
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const run = await runs.start(workspaceId, req.params.id, { correlationId: req.id, logger: req.log });
      return reply.code(202).send(run);
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalRunList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return reports.listRuns(workspaceId, req.params.id);
    },
  );

  app.get(
    '/agents/:id/eval-runs/compare',
    { schema: { params: IdParams, querystring: CompareQuery, response: { 200: EvalRunComparison } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return reports.compare(workspaceId, req.params.id, req.query.base, req.query.head);
    },
  );

  app.get(
    '/agents/:id/eval-runs/:runId',
    { schema: { params: RunParams, response: { 200: EvalRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return reports.getRun(workspaceId, req.params.id, req.params.runId);
    },
  );

  app.get('/eval/dashboard', { schema: { response: { 200: EvalDashboard } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return reports.dashboard(workspaceId);
  });
}
