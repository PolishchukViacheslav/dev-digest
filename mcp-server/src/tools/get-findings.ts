import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import { ToolInputError } from '../core/errors.js';
import { matchReviews, SEVERITIES, shapeReview } from '../core/findings.js';
import { matchAgent, resolvePull } from '../core/resolve.js';
import { FINAL_STATUSES } from '../core/run-review.js';
import { AgentArg, PrArg, RepoArg, ReviewOut } from './args.js';
import { guarded, ok } from './result.js';

export const GetFindingsInput = z.object({
  repo: RepoArg,
  pr: PrArg,
  agent: AgentArg.optional().describe('Only this agent\'s reviews (name or id). Omit for reviews of any agent.'),
  run_id: z.string().optional().describe('A specific run, e.g. the run_id returned by run_agent_on_pr. Wins over `agent`.'),
  min_severity: z.enum(SEVERITIES).default('SUGGESTION').describe('Lowest severity to return: CRITICAL, WARNING or SUGGESTION (default: all).'),
  limit: z.number().int().min(1).max(50).default(20).describe('Max findings per review (1-50, default 20).'),
  all_runs: z.boolean().default(false).describe('Return every finished review (newest first) instead of only the latest one. Ignored with `run_id`.'),
});

export const GetFindingsOutput = z.object({
  pr: z.object({ repo: z.string(), number: z.number(), title: z.string() }),
  reviews: z.array(ReviewOut).describe('newest first; one review unless all_runs is true'),
  total_findings: z.number().describe('sum of total_findings over the returned reviews'),
});

export function registerGetFindings(server: McpServer, api: DevDigestApi): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get findings of a DevDigest review',
      description:
        'Get the verdict and findings of a finished DevDigest review of a pull request. ' +
        'Pass `repo` (owner/name) and `pr` (number), plus `run_id` from run_agent_on_pr or `agent` for that agent\'s reviews; ' +
        '`all_runs: true` returns every finished review instead of the latest one. ' +
        'Returns `reviews`, each with verdict, score, total_findings, counts per severity and findings ' +
        '(severity, title, file, start_line, end_line, rationale, suggestion), most severe first.',
      inputSchema: GetFindingsInput,
      outputSchema: GetFindingsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('get_findings', async ({ repo, pr, agent, run_id, min_severity, limit, all_runs }) => {
      const a = agent ? matchAgent(await api.listAgents(), agent, { allowDisabled: true }) : undefined;
      const { repo: r, pull } = await resolvePull(api, repo, pr);
      const matched = matchReviews(await api.listReviews(pull.id), {
        ...(run_id ? { runId: run_id } : {}),
        ...(a ? { agentId: a.id } : {}),
      });

      if (matched.length === 0) {
        const runs = await api.listRuns(pull.id);
        const pending = runs.find(
          (x) => (run_id ? x.run_id === run_id : !a || x.agent_id === a.id) && !FINAL_STATUSES.has(x.status ?? ''),
        );
        const who = a ? ` by ${a.name}` : '';
        if (pending) {
          throw new ToolInputError(`The review${who} of PR #${pull.number} is still running (run_id "${pending.run_id}"). Retry in a minute.`);
        }
        const failed = run_id ? runs.find((x) => x.run_id === run_id && x.status !== 'done') : undefined;
        if (failed) {
          throw new ToolInputError(`Run ${run_id} ended with status "${failed.status}": ${failed.error ?? 'no error message'}. Start a new one with run_agent_on_pr.`);
        }
        throw new ToolInputError(
          `No finished review${who} for PR #${pull.number} in ${r.full_name}${run_id ? ` with run_id ${run_id}` : ''}. ` +
            'Start one with run_agent_on_pr.',
        );
      }

      const reviews = (all_runs && !run_id ? matched : matched.slice(0, 1)).map((rv) =>
        shapeReview(rv, { minSeverity: min_severity, limit }),
      );
      return ok({
        pr: { repo: r.full_name, number: pull.number, title: pull.title },
        reviews,
        total_findings: reviews.reduce((n, rv) => n + rv.total_findings, 0),
      });
    }),
  );
}
