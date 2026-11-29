import { IntentConfidence, IntentSource, Provider, type PrIntent } from '@devdigest/shared';
import type * as t from '../../db/schema.js';
import type { IntentPrFile, IntentPull } from './ports.js';

export type PullRow = typeof t.pullRequests.$inferSelect;
export type RepoRow = typeof t.repos.$inferSelect;
export type PrFileRow = typeof t.prFiles.$inferSelect;
export type PrIntentRow = typeof t.prIntent.$inferSelect;
export type PrIntentInsert = typeof t.prIntent.$inferInsert;

export function toIntentPull(pull: PullRow, repo: Pick<RepoRow, 'owner' | 'name'>): IntentPull {
  return {
    id: pull.id,
    workspaceId: pull.workspaceId,
    number: pull.number,
    title: pull.title,
    body: pull.body,
    base: pull.base,
    headSha: pull.headSha,
    repo: { owner: repo.owner, name: repo.name },
  };
}

export function toIntentPrFile(row: Pick<PrFileRow, 'path' | 'additions' | 'deletions' | 'patch'>): IntentPrFile {
  return { path: row.path, additions: row.additions, deletions: row.deletions, patch: row.patch };
}

/**
 * Row → PrIntent. jsonb/text columns are parsed defensively: legacy rows
 * (written by the milestone scaffolding before the intent layer) have no
 * confidence/sources/head_sha, so they map to `low` / `[]` / null — and a null
 * head_sha never matches, so such a row is re-derived on the next review.
 */
export function toPrIntent(row: PrIntentRow): PrIntent {
  const sources = IntentSource.array().safeParse(row.sources);
  const confidence = IntentConfidence.safeParse(row.confidence);
  const provider = Provider.safeParse(row.provider);
  const missing = Array.isArray(row.missingContext)
    ? row.missingContext.filter((m): m is string => typeof m === 'string')
    : [];
  return {
    intent: row.intent,
    in_scope: row.inScope,
    out_of_scope: row.outOfScope,
    confidence: confidence.success ? confidence.data : 'low',
    missing_context: missing,
    sources: sources.success ? sources.data : [],
    head_sha: row.headSha,
    provider: provider.success ? provider.data : null,
    model: row.model,
    derived_at: row.derivedAt.toISOString(),
  };
}

export function toPrIntentValues(prId: string, intent: PrIntent): PrIntentInsert {
  return {
    prId,
    intent: intent.intent,
    inScope: intent.in_scope,
    outOfScope: intent.out_of_scope,
    confidence: intent.confidence,
    missingContext: intent.missing_context,
    sources: intent.sources,
    headSha: intent.head_sha,
    provider: intent.provider,
    model: intent.model,
    derivedAt: new Date(intent.derived_at),
  };
}
