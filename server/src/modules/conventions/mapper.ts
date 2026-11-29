import type { ConventionCandidate } from '@devdigest/shared';
import type * as t from '../../db/schema.js';

export type ConventionRow = typeof t.conventions.$inferSelect;

export function toConventionCandidate(row: ConventionRow): ConventionCandidate {
  return {
    id: row.id,
    rule: row.rule,
    evidence_path: row.evidencePath ?? '',
    evidence_snippet: row.evidenceSnippet ?? '',
    confidence: row.confidence ?? 0,
    accepted: row.status === 'accepted',
    status: row.status,
    category: row.category,
    evidence_start_line: row.evidenceStartLine,
    evidence_end_line: row.evidenceEndLine,
    created_at: row.createdAt.toISOString(),
  };
}
