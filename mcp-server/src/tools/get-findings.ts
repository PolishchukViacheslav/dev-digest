import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import { ToolInputError } from '../core/errors.js';
import { clipSummary, countFindings, pickReview, SEVERITIES, shapeFindings } from '../core/findings.js';
import { matchAgent, resolvePull } from '../core/resolve.js';
import { FINAL_STATUSES } from '../core/run-review.js';
import { AgentArg, PrArg, RepoArg } from './args.js';
import { guarded, ok } from './result.js';

export const GetFindingsInput = z.object({
  repo: RepoArg,
  pr: PrArg,
  agent: AgentArg.optional().describe('Only this agent\'s latest review (name or id). Omit for the latest review of any agent.'),
  run_id: z.string().optional().describe('A specific run, e.g. the run_id returned by run_agent_on_pr. Wins over `agent`.'),
  min_severity: z.enum(SEVERITIES).default('SUGGESTION').describe('Lowest severity to return: CRITICAL, WARNING or SUGGESTION (default: all).'),
  limit: z.number().int().min(1).max(50).default(20).describe('Max findings to return (1-50, default 20).'),
});

const Finding = z.object({
  severity: z.enum(SEVERITIES),
  title: z.string(),
  file: z.string(),
  lines: z.string().describe('start-end line range in the PR head'),
  explanation: z.string(),
});

export const GetFindingsOutput = z.object({
  run_id: z.string().nullable(),
  pr: z.object({ repo: z.string(), number: z.number(), title: z.string() }),
  agent: z.string().nullable(),
  reviewed_at: z.string(),
  verdict: z.string(),
  score: z.number().nullable(),
  summary: z.string(),
  counts: z.object({ critical: z.number(), warning: z.number(), suggestion: z.number() }),
  findings: z.array(Finding),
  omitted: z.number().describe('Matching findings cut by `limit`; raise it to see them.'),
});

export function registerGetFindings(server: McpServer, api: DevDigestApi): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get findings of a DevDigest review',
      description:
        'Get the verdict and findings of a finished DevDigest review of a pull request. ' +
        'Pass `repo` (owner/name) and `pr` (number), plus `run_id` from run_agent_on_pr or `agent` for that agent\'s latest review. ' +
        'Returns verdict, score, counts per severity and findings (severity, file, lines, title, short explanation), most severe first.',
      inputSchema: GetFindingsInput,
      outputSchema: GetFindingsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('get_findings', async ({ repo, pr, agent, run_id, min_severity, limit }) => {
      const a = agent ? matchAgent(await api.listAgents(), agent, { allowDisabled: true }) : undefined;
      const { repo: r, pull } = await resolvePull(api, repo, pr);
      const review = pickReview(await api.listReviews(pull.id), {
        ...(run_id ? { runId: run_id } : {}),
        ...(a ? { agentId: a.id } : {}),
      });

      if (!review) {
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

      const { findings, omitted } = shapeFindings(review, { minSeverity: min_severity, limit });
      return ok({
        run_id: review.run_id,
        pr: { repo: r.full_name, number: pull.number, title: pull.title },
        agent: review.agent_name,
        reviewed_at: review.created_at,
        verdict: review.verdict,
        score: review.score,
        summary: clipSummary(review.summary),
        counts: countFindings(review),
        findings,
        omitted,
      });
    }),
  );
}
