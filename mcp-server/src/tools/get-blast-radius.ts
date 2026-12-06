import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { PrArg, RepoArg } from './args.js';
import { fail, guarded } from './result.js';

export const GetBlastRadiusInput = z.object({ repo: RepoArg, pr: PrArg });

const Caller = z.object({
  name: z.string(),
  at: z.string().describe('file:line of the call site'),
  url: z.string().nullable().describe('GitHub link to that line at the indexed commit'),
});

const Symbol = z.object({
  symbol: z.string(),
  file: z.string().describe('file that declares the symbol'),
  callers: z.array(Caller),
  endpoints: z.array(z.string()).describe('"METHOD /path" that depend on the symbol'),
  crons: z.array(z.string()),
});

export const GetBlastRadiusOutput = z.object({
  pr: z.object({ repo: z.string(), number: z.number(), title: z.string() }),
  summary: z.string(),
  counts: z.object({ symbols: z.number(), callers: z.number(), endpoints: z.number(), crons: z.number() }),
  degraded: z.boolean(),
  reason: z.string().nullable(),
  indexed_sha: z.string().nullable(),
  symbols: z.array(Symbol),
  no_callers: z.array(z.string()).describe('changed symbols nobody calls'),
});

/**
 * Lab stub: the contract is final, the data source is not there yet. The
 * homework adds GET /pulls/:id/blast and this tool starts calling it.
 */
export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get the blast radius of a PR',
      description:
        'Get the blast radius of a pull request: which symbols the diff changes, who calls them (file:line) and which HTTP endpoints and crons depend on them. ' +
        'Pass `repo` (owner/name) and `pr` (number). Read from the prebuilt repo index; no LLM involved.',
      inputSchema: GetBlastRadiusInput,
      outputSchema: GetBlastRadiusOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('get_blast_radius', async ({ pr }: z.infer<typeof GetBlastRadiusInput>) =>
      fail(
        `get_blast_radius is not available yet in this DevDigest build (no blast route), so there is no map for PR #${pr}. ` +
          'Use get_findings for the review, or open the PR in DevDigest.',
      ),
    ),
  );
}
