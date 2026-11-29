import { z } from 'zod';
import { Finding, Review } from '@devdigest/shared';

/**
 * Intent scope gate. When a review runs with a PR intent, the model tags each
 * finding `in_scope` (out-of-band of the shared `Finding` contract — this
 * schema is reviewer-core-local). After grounding, `applyScopeGate` drops
 * out-of-scope WARNING/SUGGESTION noise but never hides a serious problem:
 * an out-of-scope CRITICAL, or any out-of-scope `security` finding, survives as
 * one signal per distinct problem (file + category + title); duplicates of the
 * same problem are merged into it with their lines listed. Security review:
 * the scope comes from author-controlled text, so it must not be able to delete
 * security findings, and a decoy CRITICAL must not absorb a different one.
 */

export const ScopedFinding = Finding.extend({
  in_scope: z
    .boolean()
    .nullish()
    .describe('false when the finding is outside the PR intent scope (see SCOPE POLICY); omit or true otherwise'),
});
export type ScopedFinding = z.infer<typeof ScopedFinding>;

export const ScopedReviewSchema = Review.extend({ findings: z.array(ScopedFinding) });
export type ScopedReview = z.infer<typeof ScopedReviewSchema>;

export interface ScopeGateResult {
  /** Findings that survive, in original order, with `in_scope` stripped. */
  kept: Finding[];
  /** Findings kept because they were in scope (or untagged). */
  inScope: number;
  /** Out-of-scope findings removed: non-critical ones plus CRITICALs merged into a signal. */
  droppedOutOfScope: number;
  /** Serious out-of-scope signals kept (one per distinct problem). */
  outOfScopeSignals: number;
}

const OUT_OF_SCOPE_PREFIX = 'Out of scope: ';

type Taggable = Finding & { in_scope?: boolean | null };

function stripTag(f: Taggable): Finding {
  const { in_scope: _tag, ...rest } = f;
  return rest;
}

/** Out-of-scope findings that must still reach the reviewer. */
const isSerious = (f: Finding): boolean => f.severity === 'CRITICAL' || f.category === 'security';

const normTitle = (t: string): string =>
  t.toLowerCase().replace(OUT_OF_SCOPE_PREFIX.toLowerCase(), '').replace(/\s+/g, ' ').trim();

export function applyScopeGate(findings: Taggable[]): ScopeGateResult {
  // (file::category::title) → index of the strongest serious out-of-scope finding + merged ones.
  const groups = new Map<string, { best: number; members: number[] }>();
  findings.forEach((f, i) => {
    if (f.in_scope !== false || !isSerious(f)) return;
    const key = `${f.file}::${f.category}::${normTitle(f.title)}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { best: i, members: [i] });
    else {
      g.members.push(i);
      if (f.confidence > findings[g.best]!.confidence) g.best = i;
    }
  });
  const signalMembers = new Map<number, number[]>();
  for (const g of groups.values()) signalMembers.set(g.best, g.members.filter((m) => m !== g.best));

  const kept: Finding[] = [];
  let inScope = 0;
  let droppedOutOfScope = 0;
  findings.forEach((f, i) => {
    if (f.in_scope !== false) {
      inScope += 1;
      kept.push(stripTag(f));
      return;
    }
    const mergedIdx = signalMembers.get(i);
    if (mergedIdx === undefined) {
      droppedOutOfScope += 1;
      return;
    }
    const merged = mergedIdx.length;
    const mergedLines = mergedIdx.map((m) => findings[m]!.start_line).join(', ');
    const base = stripTag(f);
    kept.push({
      ...base,
      title: base.title.startsWith(OUT_OF_SCOPE_PREFIX) ? base.title : `${OUT_OF_SCOPE_PREFIX}${base.title}`,
      rationale:
        merged > 0
          ? `${base.rationale}\n\n_DevDigest: merged ${merged} duplicate out-of-scope finding(s) of this problem (line ${mergedLines}) into this signal._`
          : base.rationale,
    });
  });

  return { kept, inScope, droppedOutOfScope, outOfScopeSignals: signalMembers.size };
}
