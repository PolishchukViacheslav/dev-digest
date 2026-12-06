/**
 * Onboarding tour HTTP module.
 *
 *   GET  /repos/:id/onboarding → OnboardingTourState (stored tour + staleness; never calls the LLM)
 *   POST /repos/:id/onboarding → generate now (one structured model call at most) → OnboardingTourState
 *        404 repo (also another workspace's) · 500 on a failed write. A model or index problem is not an
 *        error: it yields a skeleton tour (or keeps the stored model tour and says so).
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { OnboardingTourState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createOnboardingService } from './wiring.js';

export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createOnboardingService(app.container);

  app.get(
    '/repos/:id/onboarding',
    { schema: { params: IdParams, response: { 200: OnboardingTourState } } },
    async (req): Promise<OnboardingTourState> => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/onboarding',
    {
      schema: { params: IdParams, response: { 200: OnboardingTourState } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req): Promise<OnboardingTourState> => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, { correlationId: req.id, logger: req.log });
    },
  );
}
