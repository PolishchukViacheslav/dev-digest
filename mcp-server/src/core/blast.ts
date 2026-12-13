/**
 * Shapes GET /pulls/:id/blast for the agent in the shared `BlastRadius`
 * contract (server/src/vendor/shared/contracts/brief.ts): `changed_symbols`,
 * `downstream` (symbol → callers {name, file, line}, endpoints_affected,
 * crons_affected) and `summary`, so the UI, the API and MCP speak one shape.
 * On top of the contract: counts, the index state, the declaring file of each
 * downstream symbol and a GitHub link per caller at the indexed commit.
 * Nothing is recomputed here.
 */
import type { ApiBlastRadius } from '../api/types.js';

const GITHUB = 'https://github.com';

export function githubLineUrl(repoFullName: string, sha: string | null, file: string, line: number): string | null {
  if (!sha) return null;
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `${GITHUB}/${repoFullName}/blob/${sha}/${path}#L${line}`;
}

export function shapeBlast(blast: ApiBlastRadius, repoFullName: string) {
  return {
    changed_symbols: blast.changed_symbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    downstream: blast.downstream.map((d) => ({
      symbol: d.symbol,
      file: d.file,
      callers: d.callers.map((c) => ({
        name: c.name,
        file: c.file,
        line: c.line,
        url: githubLineUrl(repoFullName, blast.indexed_sha, c.file, c.line),
      })),
      endpoints_affected: d.endpoints_affected,
      crons_affected: d.crons_affected,
    })),
    summary: blast.summary,
    counts: blast.counts,
    degraded: blast.degraded,
    reason: blast.reason,
    indexed_sha: blast.indexed_sha,
  };
}
