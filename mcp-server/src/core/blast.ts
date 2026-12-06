/**
 * Shapes GET /pulls/:id/blast for the agent: the same map the Overview block
 * shows (summary, counts, each changed symbol with its callers, endpoints and
 * crons, the symbols nobody calls), with callers as "file:line" plus a GitHub
 * link at the indexed commit. Nothing is recomputed here.
 */
import type { ApiBlastRadius } from '../api/types.js';

const GITHUB = 'https://github.com';

export function githubLineUrl(repoFullName: string, sha: string | null, file: string, line: number): string | null {
  if (!sha) return null;
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `${GITHUB}/${repoFullName}/blob/${sha}/${path}#L${line}`;
}

export function shapeBlast(blast: ApiBlastRadius, repoFullName: string) {
  const withCallers = new Set(blast.downstream.map((d) => d.symbol));
  return {
    summary: blast.summary,
    counts: blast.counts,
    degraded: blast.degraded,
    reason: blast.reason,
    indexed_sha: blast.indexed_sha,
    symbols: blast.downstream.map((d) => ({
      symbol: d.symbol,
      file: d.file,
      callers: d.callers.map((c) => ({
        name: c.name,
        at: `${c.file}:${c.line}`,
        url: githubLineUrl(repoFullName, blast.indexed_sha, c.file, c.line),
      })),
      endpoints: d.endpoints_affected,
      crons: d.crons_affected,
    })),
    no_callers: blast.changed_symbols.filter((s) => !withCallers.has(s.name)).map((s) => s.name),
  };
}
