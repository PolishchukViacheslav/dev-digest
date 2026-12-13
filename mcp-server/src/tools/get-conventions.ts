import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import type { ApiConventionCandidate } from '../api/types.js';
import { matchRepo } from '../core/resolve.js';
import { RepoArg } from './args.js';
import { guarded, ok } from './result.js';

export const GetConventionsInput = z.object({
  repo: RepoArg,
  include_pending: z
    .boolean()
    .default(false)
    .describe('Also return candidates nobody has accepted yet (default false: accepted only).'),
});

const ConventionOut = z.object({
  rule: z.string(),
  category: z.string(),
  status: z.string(),
  evidence: z.string().describe('file:start-end that shows the rule'),
});

export const GetConventionsOutput = z.object({
  repo: z.string(),
  last_scan_at: z.string().nullable(),
  conventions: z.array(ConventionOut),
  note: z.string().optional(),
});

function isAccepted(c: ApiConventionCandidate): boolean {
  return c.accepted || c.status === 'accepted';
}

export function registerGetConventions(server: McpServer, api: DevDigestApi): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get repo conventions',
      description:
        "Get a repository's coding conventions that DevDigest extracted from the code and reviewers enforce. " +
        'Pass `repo` as owner/name. Returns accepted rules with category and the evidence file:lines; ' +
        'set include_pending to also see unreviewed candidates.',
      inputSchema: GetConventionsInput,
      outputSchema: GetConventionsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded('get_conventions', async ({ repo, include_pending }) => {
      const r = matchRepo(await api.listRepos(), repo);
      const { last_scan_at, candidates } = await api.getConventions(r.id);
      const picked = include_pending ? candidates.filter((c) => c.status !== 'rejected') : candidates.filter(isAccepted);
      const out: z.infer<typeof GetConventionsOutput> = {
        repo: r.full_name,
        last_scan_at,
        conventions: picked.map((c) => ({
          rule: c.rule,
          category: c.category,
          status: isAccepted(c) ? 'accepted' : c.status,
          evidence: `${c.evidence_path}:${c.evidence_start_line}-${c.evidence_end_line}`,
        })),
      };
      if (candidates.length === 0) {
        out.note = 'No conventions extracted for this repo yet. Run "Extract conventions" on the repo Conventions page in DevDigest.';
      } else if (picked.length === 0) {
        const pending = candidates.filter((c) => c.status === 'pending').length;
        out.note = `No accepted conventions; ${pending} candidate(s) await review. Accept them in DevDigest, or call again with include_pending: true.`;
      }
      return ok(out);
    }),
  );
}
