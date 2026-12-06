import type { McpServer, ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import type { Config } from '../config.js';
import { countFindings, pickReview } from '../core/findings.js';
import { matchAgent, resolvePull } from '../core/resolve.js';
import { runReviewAndWait } from '../core/run-review.js';
import { AgentArg, PrArg, RepoArg } from './args.js';
import { fail, guarded, ok } from './result.js';

export const RunAgentOnPrInput = z.object({ repo: RepoArg, pr: PrArg, agent: AgentArg });

export const RunAgentOnPrOutput = z.object({
  run_id: z.string(),
  status: z.enum(['done', 'running']),
  pr: z.object({ repo: z.string(), number: z.number(), title: z.string() }),
  agent: z.string(),
  duration_ms: z.number().nullable(),
  verdict: z.string().nullable(),
  score: z.number().nullable(),
  counts: z.object({ critical: z.number(), warning: z.number(), suggestion: z.number() }).nullable(),
  next: z.string(),
});

export function registerRunAgentOnPr(
  server: McpServer,
  api: DevDigestApi,
  config: Pick<Config, 'runTimeoutMs' | 'pollIntervalMs'>,
): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run a DevDigest review on a PR',
      description:
        'Run a DevDigest reviewer agent on a pull request and wait until the review finishes (usually under a minute). ' +
        'Pass `repo` (owner/name), `pr` (number) and `agent` (name or id from list_agents). ' +
        'Returns run_id, verdict, score and finding counts; then call get_findings with the run_id for the findings.',
      inputSchema: RunAgentOnPrInput,
      outputSchema: RunAgentOnPrOutput,
      // Starts a new run (writes a run + review in DevDigest) and sends the diff to the
      // agent's LLM provider. It cannot change agents, settings, repos or findings:
      // the API client only allows POST /pulls/:id/review.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    guarded('run_agent_on_pr', async ({ repo, pr, agent }: z.infer<typeof RunAgentOnPrInput>, ctx: ServerContext) => {
      const a = matchAgent(await api.listAgents(), agent);
      const { repo: r, pull } = await resolvePull(api, repo, pr);
      // A review takes 10 s – 2 min. Progress notifications keep clients that
      // reset their request timeout on progress from giving up mid-run.
      const progressToken = ctx.mcpReq._meta?.progressToken;
      const outcome = await runReviewAndWait(api, pull, a.id, {
        timeoutMs: config.runTimeoutMs,
        pollMs: config.pollIntervalMs,
        signal: ctx.mcpReq.signal,
        ...(progressToken !== undefined
          ? {
              onPoll: (elapsedMs: number) => {
                const seconds = Math.round(elapsedMs / 1000);
                ctx.mcpReq
                  .notify({
                    method: 'notifications/progress',
                    params: { progressToken, progress: seconds, message: `${a.name} is reviewing PR #${pull.number} (${seconds} s)` },
                  })
                  .catch(() => {});
              },
            }
          : {}),
      });
      const base = {
        run_id: outcome.runId,
        pr: { repo: r.full_name, number: pull.number, title: pull.title },
        agent: a.name,
        duration_ms: outcome.run?.duration_ms ?? null,
      };

      if (outcome.timedOut) {
        return ok({
          ...base,
          status: 'running' as const,
          verdict: null,
          score: null,
          counts: null,
          next: `The review is still running. Call get_findings with run_id "${outcome.runId}" in a minute.`,
        });
      }
      if (outcome.run?.status !== 'done') {
        return fail(
          `Review run ${outcome.runId} of PR #${pull.number} by ${a.name} ended with status "${outcome.run?.status}": ` +
            `${outcome.run?.error ?? 'no error message'}. Check the run in DevDigest (PR page → Timeline) and the API's provider keys in server/.env.`,
        );
      }

      const review = pickReview(await api.listReviews(pull.id), { runId: outcome.runId });
      return ok({
        ...base,
        status: 'done' as const,
        verdict: review?.verdict ?? null,
        score: review?.score ?? null,
        counts: review ? countFindings(review) : null,
        next: `Call get_findings with repo "${r.full_name}", pr ${pull.number} and run_id "${outcome.runId}" for the findings.`,
      });
    }),
  );
}
