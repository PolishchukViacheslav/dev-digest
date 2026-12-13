/** Argument schemas shared by several tools, so names and hints stay identical. */
import { z } from 'zod';

export const RepoArg = z
  .string()
  .min(1)
  .describe('Repository as owner/name, e.g. "ai-agentic-engineering-neo/dev-digest" (a bare name works if unique, so does the DevDigest repo id).');

export const PrArg = z.number().int().positive().describe('Pull request number on GitHub, e.g. 3.');

export const AgentArg = z
  .string()
  .min(1)
  .describe('Reviewer agent name (e.g. "Security Reviewer") or id from list_agents.');

/** One finding, as run_agent_on_pr and get_findings return it. */
export const FindingOut = z.object({
  severity: z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']),
  title: z.string(),
  file: z.string(),
  start_line: z.number().describe('first line in the PR head'),
  end_line: z.number(),
  rationale: z.string().describe('why it is a problem (clipped to 600 chars)'),
  suggestion: z.string().nullable().describe('how to fix it, when the reviewer gave one'),
});

export const SeverityCountsOut = z.object({ critical: z.number(), warning: z.number(), suggestion: z.number() });

/** One review: verdict, totals and its findings (most severe first). */
export const ReviewOut = z.object({
  run_id: z.string().nullable(),
  agent: z.string().nullable(),
  reviewed_at: z.string(),
  verdict: z.string(),
  score: z.number().nullable(),
  summary: z.string(),
  total_findings: z.number().describe('live (not dismissed) findings of this review, before min_severity / limit'),
  counts: SeverityCountsOut,
  findings: z.array(FindingOut),
  omitted: z.number().describe('matching findings cut by `limit`; raise it to see them'),
});
