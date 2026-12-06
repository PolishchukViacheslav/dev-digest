import { ZodError } from 'zod';
import type {
  OnboardingSkeletonReason,
  OnboardingTour,
  OnboardingTourState,
  StructuredResult,
} from '@devdigest/shared';
import { ConfigError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { createPromptLogger } from '../../platform/prompt-log.js';
import { collectFacts } from './application/collect-facts.js';
import { ONBOARDING_CALL } from './constants.js';
import { OnboardingAnswer } from './domain/answer.js';
import { buildOnboardingInput, type TrimStep } from './domain/input.js';
import { buildModelTour, buildSkeletonTour, pickPreModelReason } from './domain/tour.js';
import { validateAnswer } from './domain/validate.js';
import type { OnboardingCallContext, OnboardingRepo, OnboardingServiceDeps } from './ports.js';

type ModelFailure = Extract<OnboardingSkeletonReason, 'model_failed' | 'model_invalid_output'>;

/**
 * Sorts a provider error into "the model answered but never produced a valid structure" or "the
 * call failed". The LLM adapters raise an `ExternalServiceError` carrying the last raw answer
 * (`details.raw`) only for the first class, so that is the type signal; a `ZodError` counts too.
 * Matching the message is a last resort, and the caller logs when it was needed.
 */
export function classifyModelError(err: unknown): { reason: ModelFailure; by: 'type' | 'message' | null } {
  if (err instanceof ZodError) return { reason: 'model_invalid_output', by: 'type' };
  if (err instanceof ExternalServiceError) {
    const d = err.details;
    if (typeof d === 'object' && d !== null && 'raw' in d) return { reason: 'model_invalid_output', by: 'type' };
  }
  if (err instanceof Error && /schema validation/i.test(err.message)) {
    return { reason: 'model_invalid_output', by: 'message' };
  }
  return { reason: 'model_failed', by: null };
}

/** What the single `onboarding.llm` line carries: structure and numbers only, never text. */
interface LlmLog {
  indexedSha: string | null;
  mode: 'model' | 'skeleton' | null;
  skeletonReason: OnboardingSkeletonReason | null;
  replaced: boolean;
  calls: 0 | 1;
  reasks: number;
  provider: string | null;
  model: string | null;
  estInputTokens: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  durationMs: number;
  factsMs: number | null;
  trimSteps: TrimStep[];
  droppedWhy: number;
  droppedLinks: number;
  droppedTasks: number;
  droppedSteps: number;
  /** How a call failure was sorted: by error type, by message (fallback) or not at all. */
  classifiedBy: 'type' | 'message' | null;
}

const newLog = (): LlmLog => ({
  indexedSha: null,
  mode: null,
  skeletonReason: null,
  replaced: false,
  calls: 0,
  reasks: 0,
  provider: null,
  model: null,
  estInputTokens: null,
  tokensIn: null,
  tokensOut: null,
  costUsd: null,
  durationMs: 0,
  factsMs: null,
  trimSteps: [],
  droppedWhy: 0,
  droppedLinks: 0,
  droppedTasks: 0,
  droppedSteps: 0,
  classifiedBy: null,
});

const asSha = (sha: string | null | undefined): string | null => (sha ? sha : null);

/**
 * Onboarding use cases: read the stored tour (never a model call) and generate a new one (facts →
 * at most one structured completion). Any trouble on the way ends in a skeleton tour, which never
 * replaces a stored model-written tour. Logs carry structure only.
 */
export class OnboardingService {
  constructor(private readonly deps: OnboardingServiceDeps) {}

  async get(workspaceId: string, repoId: string): Promise<OnboardingTourState> {
    await this.requireRepo(workspaceId, repoId);
    const tour = await this.deps.store.getTour(repoId);
    const state = await this.deps.index.getIndexState(repoId);
    return this.state(repoId, asSha(state.lastIndexedSha), tour, null);
  }

  async generate(workspaceId: string, repoId: string, ctx: OnboardingCallContext): Promise<OnboardingTourState> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const plog = createPromptLogger(ctx.logger, { correlationId: ctx.correlationId, repoId }, this.deps.verbose);
    const log = newLog();
    const started = Date.now();
    try {
      return await this.run(workspaceId, repo, log);
    } finally {
      log.durationMs = Date.now() - started;
      plog.info({ event: 'onboarding.llm', ...log }, `onboarding.llm calls=${log.calls} reasks=${log.reasks}`);
    }
  }

  // ---------------------------------------------------------------- internals

  private async run(workspaceId: string, repo: OnboardingRepo, log: LlmLog): Promise<OnboardingTourState> {
    const { deps } = this;
    const facts = await collectFacts(repo, { index: deps.index, clone: deps.clone });
    log.factsMs = facts.factsMs;
    log.indexedSha = facts.repo.indexedSha;

    let tour: OnboardingTour | null = null;
    let reason: OnboardingSkeletonReason | null = pickPreModelReason({
      clonePresent: facts.clonePresent,
      rankedCount: facts.rankedFiles.length,
      indexStatus: facts.repo.indexStatus,
    });

    if (reason === null) {
      const choice = await deps.resolveModel(workspaceId);
      log.provider = choice.provider;
      log.model = choice.model;

      let llm: Awaited<ReturnType<OnboardingServiceDeps['getLlm']>> | null = null;
      try {
        llm = await deps.getLlm(choice.provider);
      } catch (err) {
        if (!(err instanceof ConfigError)) throw err;
        reason = 'model_not_configured';
      }

      if (llm) {
        const input = buildOnboardingInput(facts);
        log.estInputTokens = input.estTokens;
        log.trimSteps = input.trimSteps;
        if (input.overBudget) {
          reason = 'input_over_budget';
        } else {
          const outcome = await this.callModel(llm, choice.model, input.messages, repo, log);
          if (outcome.ok) {
            try {
              const validated = validateAnswer(outcome.data, input.sent);
              log.droppedWhy = validated.dropped.why;
              log.droppedLinks = validated.dropped.links;
              log.droppedTasks = validated.dropped.tasks;
              log.droppedSteps = validated.dropped.steps;
              tour = buildModelTour(input.sent, validated, {
                generatedAt: new Date().toISOString(),
                provider: choice.provider,
                model: choice.model,
              });
            } catch {
              reason = 'model_invalid_output';
            }
          } else {
            reason = outcome.reason;
          }
        }
      }
    }

    if (tour === null) {
      const why = reason ?? 'model_failed';
      tour = buildSkeletonTour(facts, why, { generatedAt: new Date().toISOString() });
      reason = why;
    }
    log.mode = tour.mode;
    log.skeletonReason = tour.skeleton_reason;

    // A skeleton never overwrites a stored model-written tour.
    const stored = await deps.store.getTour(repo.id);
    if (tour.mode === 'skeleton' && stored?.mode === 'model') {
      return this.state(repo.id, facts.repo.indexedSha, stored, tour.skeleton_reason);
    }
    await deps.store.saveTour(repo.id, tour);
    log.replaced = true;
    return this.state(repo.id, facts.repo.indexedSha, tour, null);
  }

  private async callModel(
    llm: Awaited<ReturnType<OnboardingServiceDeps['getLlm']>>,
    model: string,
    messages: Parameters<typeof llm.completeStructured>[0]['messages'],
    repo: OnboardingRepo,
    log: LlmLog,
  ): Promise<{ ok: true; data: OnboardingAnswer } | { ok: false; reason: ModelFailure }> {
    log.calls = 1;
    let res: StructuredResult<OnboardingAnswer>;
    try {
      res = await llm.completeStructured<OnboardingAnswer>({
        model,
        schema: OnboardingAnswer,
        schemaName: ONBOARDING_CALL.schemaName,
        messages,
        temperature: ONBOARDING_CALL.temperature,
        maxTokens: ONBOARDING_CALL.maxTokens,
        timeoutMs: ONBOARDING_CALL.timeoutMs,
        maxRetries: ONBOARDING_CALL.maxRetries,
        sessionId: `onboarding:${repo.fullName}`,
      });
    } catch (err) {
      const { reason, by } = classifyModelError(err);
      log.classifiedBy = by;
      // The adapter re-asks once before it gives up on a structure.
      log.reasks = reason === 'model_invalid_output' ? 1 : 0;
      return { ok: false, reason };
    }
    log.reasks = Math.min(1, Math.max(0, res.attempts - 1));
    log.tokensIn = res.tokensIn;
    log.tokensOut = res.tokensOut;
    log.costUsd = res.costUsd; // null stays null
    return { ok: true, data: res.data };
  }

  private state(
    repoId: string,
    current: string | null,
    tour: OnboardingTour | null,
    notReplacedReason: OnboardingSkeletonReason | null,
  ): OnboardingTourState {
    return {
      repo_id: repoId,
      current_indexed_sha: current,
      stale: !!tour && !!current && tour.indexed_sha !== current,
      tour,
      not_replaced_reason: notReplacedReason,
    };
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo> {
    const repo = await this.deps.store.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }
}
