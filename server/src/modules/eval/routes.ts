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
 *
 * Phase 3 — single-case runs, manual cases, skill evals (A15–A20):
 *   POST   /findings/:id/eval-case-run              200 EvalCaseRun (draft, stores nothing; rate limited)
 *   POST   /agents/:id/eval-cases                   201 EvalCase (New eval case)
 *   POST   /agents/:id/eval-case-runs               200 EvalCaseRun (draft, stores nothing; rate limited)
 *   POST   /agents/:id/eval-cases/:caseId/runs      200 EvalCaseRun (stored `case` run; rate limited)
 *   GET    /skills/:id/eval-cases                   200 EvalCaseSummary[]
 *   POST   /skills/:id/eval-cases                   201 EvalCase
 *   GET    /skills/:id/eval-cases/:caseId           200 EvalCase
 *   PATCH  /skills/:id/eval-cases/:caseId           200 EvalCase
 *   DELETE /skills/:id/eval-cases/:caseId           204
 *   POST   /skills/:id/eval-case-runs               200 EvalCaseRun (draft; rate limited)
 *   POST   /skills/:id/eval-cases/:caseId/runs      200 EvalCaseRun (stored `case` run; rate limited)
 *   POST   /skills/:id/eval-runs                    202 EvalRunSummary (rate limited)
 *   GET    /skills/:id/eval-runs                    200 EvalRunList (callout always null)
 *   GET    /skills/:id/eval-runs/:runId             200 EvalRunDetail
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCase,
  EvalCaseCreate,
  EvalCaseDraft,
  EvalCasePatch,
  EvalCasePreview,
  EvalCaseRun,
  EvalCaseSummary,
  EvalDashboard,
  EvalFindingCaseDraft,
  EvalManualCaseCreate,
  EvalRunAgentChoice,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunList,
  EvalRunSummary,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { CASE_RUN_RATE_PER_MINUTE } from './constants.js';
import { createEvalServices } from './wiring.js';

const CaseParams = z.object({ id: z.string().uuid(), caseId: z.string().uuid() });
const RunParams = z.object({ id: z.string().uuid(), runId: z.string().uuid() });
const CompareQuery = z.object({ base: z.string().uuid(), head: z.string().uuid() });
const CASE_RUN_LIMIT = { rateLimit: { max: CASE_RUN_RATE_PER_MINUTE, timeWindow: '1 minute' } };
const skillOwner = (id: string) => ({ kind: 'skill', id }) as const;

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

  // ---- Phase 3: single-case runs and manual cases of an agent ----

  app.post(
    '/findings/:id/eval-case-run',
    { schema: { params: IdParams, body: EvalFindingCaseDraft, response: { 200: EvalCaseRun } }, config: CASE_RUN_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return runs.runFindingDraft(workspaceId, req.params.id, req.body, { correlationId: req.id, logger: req.log });
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalManualCaseCreate, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      return reply.code(201).send(await cases.createManual(workspaceId, req.params.id, req.body));
    },
  );

  app.post(
    '/agents/:id/eval-case-runs',
    { schema: { params: IdParams, body: EvalCaseDraft, response: { 200: EvalCaseRun } }, config: CASE_RUN_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return runs.runDraft(workspaceId, req.params.id, req.body, { correlationId: req.id, logger: req.log });
    },
  );

  app.post(
    '/agents/:id/eval-cases/:caseId/runs',
    { schema: { params: CaseParams, response: { 200: EvalCaseRun } }, config: CASE_RUN_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return runs.runSavedCase(workspaceId, req.params.id, req.params.caseId, undefined, {
        correlationId: req.id,
        logger: req.log,
      });
    },
  );

  // ---- Phase 3: skill-owned cases and skill runs (executed by a chosen agent, A16) ----

  app.get(
    '/skills/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: z.array(EvalCaseSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.list(workspaceId, skillOwner(req.params.id));
    },
  );

  app.post(
    '/skills/:id/eval-cases',
    { schema: { params: IdParams, body: EvalManualCaseCreate, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      return reply.code(201).send(await cases.createManual(workspaceId, skillOwner(req.params.id), req.body));
    },
  );

  app.get(
    '/skills/:id/eval-cases/:caseId',
    { schema: { params: CaseParams, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.get(workspaceId, skillOwner(req.params.id), req.params.caseId);
    },
  );

  app.patch(
    '/skills/:id/eval-cases/:caseId',
    { schema: { params: CaseParams, body: EvalCasePatch, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.update(workspaceId, skillOwner(req.params.id), req.params.caseId, req.body);
    },
  );

  app.delete('/skills/:id/eval-cases/:caseId', { schema: { params: CaseParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    await cases.remove(workspaceId, skillOwner(req.params.id), req.params.caseId);
    return reply.code(204).send();
  });

  app.post(
    '/skills/:id/eval-case-runs',
    { schema: { params: IdParams, body: EvalCaseDraft, response: { 200: EvalCaseRun } }, config: CASE_RUN_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return runs.runDraft(workspaceId, skillOwner(req.params.id), req.body, { correlationId: req.id, logger: req.log });
    },
  );

  app.post(
    '/skills/:id/eval-cases/:caseId/runs',
    { schema: { params: CaseParams, body: EvalRunAgentChoice, response: { 200: EvalCaseRun } }, config: CASE_RUN_LIMIT },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return runs.runSavedCase(workspaceId, skillOwner(req.params.id), req.params.caseId, req.body.agent_id, {
        correlationId: req.id,
        logger: req.log,
      });
    },
  );

  app.post(
    '/skills/:id/eval-runs',
    {
      schema: { params: IdParams, body: EvalRunAgentChoice, response: { 202: EvalRunSummary } },
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const run = await runs.startSkill(workspaceId, req.params.id, req.body.agent_id, {
        correlationId: req.id,
        logger: req.log,
      });
      return reply.code(202).send(run);
    },
  );

  app.get(
    '/skills/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalRunList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return reports.listRuns(workspaceId, skillOwner(req.params.id));
    },
  );

  app.get(
    '/skills/:id/eval-runs/:runId',
    { schema: { params: RunParams, response: { 200: EvalRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return reports.getRun(workspaceId, skillOwner(req.params.id), req.params.runId);
    },
  );
}
