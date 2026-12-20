// Covers:
// - entries of another repository are excluded, wide-scope entries apply everywhere (MAR-AC27)
// - archived and unrelated entries are excluded
// - an entry anchored to a changed file is relevant, as is one sharing >= 2 terms with the diff
// - ranking: anchored first, then confidence, then recency of use
// - selection stops at 8 entries and at 1,500 estimated tokens
import { describe, it, expect } from 'vitest';
import type { MemoryEntry, UnifiedDiff } from '@devdigest/shared';
import { diffSignals, selectRelevant } from '../src/modules/memory/domain/relevance.js';

const diff = (files: string[], body = ''): UnifiedDiff =>
  ({
    files: files.map((path) => ({ path })),
    raw: `diff --git a/${files[0]} b/${files[0]}\n--- a/${files[0]}\n+++ b/${files[0]}\n@@ -1,1 +1,1 @@ function charge\n+${body}`,
  }) as unknown as UnifiedDiff;

let seq = 0;
const entry = (over: Partial<MemoryEntry> = {}): MemoryEntry => {
  seq += 1;
  return {
    id: `e${String(seq).padStart(2, '0')}`,
    content: 'unrelated words here',
    scope: 'repo',
    kind: 'learning',
    confidence: 0.9,
    sources: [],
    repo_id: 'repo-1',
    repo_full_name: 'acme/api',
    state: 'active',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    last_used_at: null,
    history: [],
    ...over,
  } as MemoryEntry;
};

const tokens = (t: string) => t.length; // 1 token per char: deterministic
const signals = diffSignals(diff(['src/billing/invoice.ts'], 'retryPayment stripeClient'));

describe('selectRelevant', () => {
  it('excludes other repos, archived and unrelated entries; includes anchored, term-sharing and wide ones', () => {
    const anchored = entry({ sources: [{ context: 'c', file: 'src/billing/invoice.ts' }] });
    const sharing = entry({ content: 'always wrap retryPayment with stripeClient guard' });
    const wide = entry({ scope: 'team', repo_id: null, content: 'retryPayment needs stripeClient idempotency' });
    const otherRepo = entry({ repo_id: 'repo-2', content: 'retryPayment stripeClient' });
    const archived = entry({ state: 'archived', content: 'retryPayment stripeClient' });
    const unrelated = entry({ content: 'completely different topic' });
    const oneTerm = entry({ content: 'only retry here' });

    const picked = selectRelevant([otherRepo, archived, unrelated, oneTerm, anchored, sharing, wide], 'repo-1', signals, tokens);
    // contract: only active, repo-covered, relevant entries; anchored one ranks first
    expect(picked.map((e) => e.id).sort()).toEqual([anchored.id, sharing.id, wide.id].sort());
    expect(picked[0]!.id).toBe(anchored.id);
  });

  it('orders by confidence then recency of use', () => {
    const base = { content: 'retryPayment stripeClient' };
    const low = entry({ ...base, confidence: 0.5 });
    const highOld = entry({ ...base, confidence: 0.9, last_used_at: '2026-11-01T00:00:00.000Z' });
    const highNew = entry({ ...base, confidence: 0.9, last_used_at: '2026-12-10T00:00:00.000Z' });
    // contract: higher confidence first; equal confidence → most recently used first
    expect(selectRelevant([low, highOld, highNew], 'repo-1', signals, tokens).map((e) => e.id)).toEqual([
      highNew.id,
      highOld.id,
      low.id,
    ]);
  });

  it('caps at 8 entries and at 1,500 tokens', () => {
    const many = Array.from({ length: 12 }, () => entry({ content: 'retryPayment stripeClient' }));
    // contract: at most 8 entries
    expect(selectRelevant(many, 'repo-1', signals, tokens)).toHaveLength(8);

    const big = (n: number) => entry({ content: `retryPayment stripeClient ${'x'.repeat(n)}`, confidence: 0.9 - n / 100000 });
    const fat = [big(700), big(700), big(700)]; // each ~ 725 chars → 2 fit in 1500, 3rd does not
    // contract: the longest prefix within the token budget
    expect(selectRelevant(fat, 'repo-1', signals, tokens)).toHaveLength(2);
  });
});
