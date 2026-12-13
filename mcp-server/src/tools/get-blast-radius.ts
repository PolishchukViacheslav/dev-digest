import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import { shapeBlast } from '../core/blast.js';
import { resolvePull } from '../core/resolve.js';
import { PrArg, RepoArg } from './args.js';
import { guarded, ok } from './result.js';

export const GetBlastRadiusInput = z.object({ repo: RepoArg, pr: PrArg });

// The shared BlastRadius contract (changed_symbols, downstream, summary) plus
// counts, the index state and a GitHub link per caller.
const ChangedSymbol = z.object({ name: z.string(), file: z.string(), kind: z.string() });

const Caller = z.object({
  name: z.string().describe('the calling function or method'),
  file: z.string(),
  line: z.number().describe('1-based line of the call site at the indexed commit'),
  url: z.string().nullable().describe('GitHub link to that line at the indexed commit'),
});

const Downstream = z.object({
  symbol: z.string().describe('changed symbol that has callers'),
  file: z.string().describe('file that declares the symbol'),
  callers: z.array(Caller),
  endpoints_affected: z.array(z.string()).describe('"METHOD /path" that may depend on the symbol'),
  crons_affected: z.array(z.string()),
});

export const GetBlastRadiusOutput = z.object({
  pr: z.object({ repo: z.string(), number: z.number(), title: z.string() }),
  changed_symbols: z.array(ChangedSymbol).describe('symbols declared in the changed files; those missing from downstream have no callers'),
  downstream: z.array(Downstream).describe('most important first'),
  summary: z.string(),
  counts: z.object({ symbols: z.number(), callers: z.number(), endpoints: z.number(), crons: z.number() }),
  degraded: z.boolean(),
  reason: z.string().nullable(),
  indexed_sha: z.string().nullable(),
  hint: z.string().optional().describe('what to do when the index is incomplete'),
});

/**
 * Returns the same map as the Blast radius block on the PR Overview tab: it
 * calls the same route (GET /pulls/:id/blast), which reads the repo-intel index
 * built at clone time. Nothing is parsed again and no model is called.
 */
export function registerGetBlastRadius(server: McpServer, api: DevDigestApi): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get the blast radius of a PR',
      description:
        'Get the blast radius of a pull request — call it to see what else a PR can break before reviewing or merging it: ' +
        'which symbols the diff changes (changed_symbols), who calls them (downstream[].callers with file, line and a GitHub link) ' +
        'and which HTTP endpoints and crons depend on them. ' +
        'Pass `repo` (owner/name) and `pr` (number). Read from the prebuilt repo index; no LLM involved.',
      inputSchema: GetBlastRadiusInput,
      outputSchema: GetBlastRadiusOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('get_blast_radius', async ({ repo, pr }: z.infer<typeof GetBlastRadiusInput>) => {
      const { repo: r, pull } = await resolvePull(api, repo, pr);
      // The map is built from the PR's stored changed files; GET /pulls/:id
      // refreshes them from GitHub first (an older PR may have none stored yet).
      await api.getPull(pull.id);
      const blast = await api.getBlast(pull.id);
      return ok({
        pr: { repo: r.full_name, number: pull.number, title: pull.title },
        ...shapeBlast(blast, r.full_name),
        ...(blast.degraded
          ? {
              hint:
                `The repo index is incomplete (${blast.reason ?? 'unknown reason'}), so this map may miss callers. ` +
                "Press Resync next to the badge in the PR's Blast radius block in DevDigest, then call this tool again once indexing finishes.",
            }
          : {}),
      });
    }),
  );
}
