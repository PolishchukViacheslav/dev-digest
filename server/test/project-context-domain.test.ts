import { describe, expect, it } from 'vitest';
import { PROJECT_CONTEXT_TOKEN_BUDGET } from '@devdigest/shared';
import {
  applyBudget,
  buildDocList,
  countUsedBy,
  docTypeOf,
  formatRunLogLine,
  inheritedDocs,
  isSafeRelPath,
  matchesDocPattern,
  resolveRunPaths,
} from '../src/modules/project-context/domain.js';
import { DEFAULT_DOC_PATTERN, TRUNCATION_MARKER } from '../src/modules/project-context/constants.js';
import { estimateTokens } from '../src/platform/prompt.js';

describe('project-context domain', () => {
  it('isSafeRelPath rejects traversal, absolute, NUL and over-long paths', () => {
    expect(isSafeRelPath('docs/a.md')).toBe(true);
    for (const bad of ['', '/etc/a.md', '../a.md', 'docs/../a.md', 'docs//a.md', 'docs\\a.md', 'a\0.md', `${'a'.repeat(513)}.md`, 'docs/']) {
      expect(isSafeRelPath(bad), bad).toBe(false);
    }
    expect(isSafeRelPath('a'.repeat(512))).toBe(true);
  });

  it('matchesDocPattern: default pattern skips dot-dirs and excluded dirs; custom pattern names .devdigest/specs', () => {
    const m = (p: string, pat = DEFAULT_DOC_PATTERN) => matchesDocPattern(p, pat);
    expect(m('docs/a.md')).toBe(true);
    expect(m('a/b/specs/x/y.md')).toBe(true);
    expect(m('insights/a.md')).toBe(true);
    expect(m('docs/a.txt')).toBe(false);
    expect(m('README.md')).toBe(false);
    expect(m('.devdigest/specs/a.md')).toBe(false);
    expect(m('docs/.hidden/a.md')).toBe(false);
    expect(m('node_modules/pkg/docs/a.md')).toBe(false);
    expect(m('docs/vendor/a.md')).toBe(false);
    expect(m('../docs/a.md')).toBe(false);
    // case-sensitive on every OS
    expect(m('DOCS/a.md')).toBe(false);
    expect(m('Docs/a.md')).toBe(false);
    expect(m('docs/A.MD')).toBe(false);
    // custom pattern
    expect(m('.devdigest/specs/a.md', '.devdigest/specs/**/*.md')).toBe(true);
    expect(m('docs/a.md', '.devdigest/specs/**/*.md')).toBe(false);
  });

  it('docTypeOf picks the deepest root', () => {
    expect(docTypeOf('docs/specs/a.md')).toBe('specs');
    expect(docTypeOf('specs/docs/a.md')).toBe('docs');
    expect(docTypeOf('a/insights/b.md')).toBe('insights');
    expect(docTypeOf('.devdigest/notes/a.md')).toBe('other');
    expect(docTypeOf('specs.md')).toBe('other');
  });

  it('buildDocList caps at 1,000 in path order with total and truncated', () => {
    const docs = Array.from({ length: 1_005 }, (_, i) => ({
      path: `docs/${String(1_004 - i).padStart(4, '0')}.md`,
      status: 'ok' as const,
      tokens: 2,
    }));
    const list = buildDocList({ repoId: 'r1', pattern: 'p', cloned: true, docs, usedBy: new Map([['docs/0000.md', 3]]) });
    expect(list.docs).toHaveLength(1_000);
    expect(list.docs[0]).toMatchObject({ path: 'docs/0000.md', type: 'docs', tokens: 2, used_by: 3 });
    expect(list.docs[999]?.path).toBe('docs/0999.md');
    expect(list.total_files).toBe(1_005);
    expect(list.truncated).toBe(true);
    expect(list.total_tokens).toBe(2_000);
    const small = buildDocList({
      repoId: 'r1', pattern: 'p', cloned: true,
      docs: [{ path: 'docs/big.md', status: 'too_large', tokens: null }],
    });
    expect(small.docs[0]?.tokens).toBeNull();
    expect(small.truncated).toBe(false);
    const walkCut = buildDocList({ repoId: 'r1', pattern: 'p', cloned: true, walkTruncated: true, docs: [] });
    expect(walkCut.truncated).toBe(true);
  });

  it('countUsedBy counts distinct agents, enabled skills only', () => {
    const used = countUsedBy({
      agents: [
        { id: 'a1', paths: ['docs/x.md'] },
        { id: 'a2', paths: [] },
        { id: 'a3', paths: [] },
      ],
      skills: [
        { id: 's1', enabled: true, paths: ['docs/x.md', 'docs/y.md'] },
        { id: 's2', enabled: false, paths: ['docs/z.md'] },
      ],
      links: [
        { agentId: 'a1', skillId: 's1' },
        { agentId: 'a2', skillId: 's1' },
        { agentId: 'a3', skillId: 's2' },
      ],
    });
    expect(used.get('docs/x.md')).toBe(2);
    expect(used.get('docs/y.md')).toBe(2);
    expect(used.get('docs/z.md')).toBeUndefined();
  });

  it('resolveRunPaths: agent first, then enabled skills in agent order, first occurrence wins', () => {
    const skills = [
      { id: 's1', name: 'One', enabled: true, paths: ['b.md', 'a.md'] },
      { id: 's2', name: 'Two', enabled: false, paths: ['off.md'] },
      { id: 's3', name: 'Three', enabled: true, paths: ['b.md', 'c.md'] },
    ];
    const out = resolveRunPaths(['a.md'], skills);
    expect(out.map((e) => e.path)).toEqual(['a.md', 'b.md', 'c.md']);
    expect(out[0]?.source).toEqual({ kind: 'agent' });
    expect(out[1]?.source).toEqual({ kind: 'skill', skillId: 's1', skillName: 'One' });
    expect(out[2]?.source).toEqual({ kind: 'skill', skillId: 's3', skillName: 'Three' });
    expect(inheritedDocs(['a.md'], skills)).toEqual([
      { path: 'b.md', skill_id: 's1', skill_name: 'One' },
      { path: 'c.md', skill_id: 's3', skill_name: 'Three' },
    ]);
  });

  it('applyBudget truncates the crossing document with the marker and marks later ones over_budget', () => {
    const doc = (n: number) => 'x'.repeat(n * 4);
    const r = applyBudget(
      [
        { path: 'a.md', status: 'ok', content: doc(60) },
        { path: 'gone.md', status: 'missing', content: null },
        { path: 'big.md', status: 'too_large', content: null },
        { path: 'b.md', status: 'ok', content: doc(100) },
        { path: 'c.md', status: 'ok', content: doc(5) },
      ],
      100,
    );
    expect(r.specsRead).toEqual([
      { path: 'a.md', tokens: 60, status: 'used' },
      { path: 'gone.md', tokens: 0, status: 'skipped_missing' },
      { path: 'big.md', tokens: 0, status: 'unreadable' },
      { path: 'b.md', tokens: r.specsRead[3]?.tokens, status: 'truncated' },
      { path: 'c.md', tokens: 0, status: 'over_budget' },
    ]);
    const cut = r.injected[1]!;
    expect(cut.content.endsWith(TRUNCATION_MARKER)).toBe(true);
    // marker is inside the budget; tokens come from the injected text
    expect(r.specsRead[3]?.tokens).toBe(estimateTokens(cut.content));
    expect(60 + (r.specsRead[3]?.tokens ?? 0)).toBeLessThanOrEqual(100);
    expect(r.injected.map((i) => i.path)).toEqual(['a.md', 'b.md']);
  });

  it('applyBudget boundaries: exact fit, one over, only marker-sized room left, default budget', () => {
    const markerTokens = estimateTokens(TRUNCATION_MARKER);
    const exact = applyBudget([{ path: 'a.md', status: 'ok', content: 'x'.repeat(40) }], 10);
    expect(exact.specsRead[0]).toEqual({ path: 'a.md', tokens: 10, status: 'used' });

    const over = applyBudget([{ path: 'a.md', status: 'ok', content: 'x'.repeat(41) }], 10 + markerTokens + 2);
    expect(over.specsRead[0]?.status).toBe('used'); // fits in the larger budget

    const tight = applyBudget([{ path: 'a.md', status: 'ok', content: 'x'.repeat(4_000) }], markerTokens + 3);
    expect(tight.specsRead[0]?.status).toBe('truncated');
    expect(tight.specsRead[0]!.tokens).toBeLessThanOrEqual(markerTokens + 3);

    for (const left of [0, 1, markerTokens - 1]) {
      const r = applyBudget([{ path: 'a.md', status: 'ok', content: 'x'.repeat(4_000) }], left);
      expect(r.specsRead[0], `left=${left}`).toEqual({ path: 'a.md', tokens: 0, status: 'over_budget' });
      expect(r.injected).toEqual([]);
    }

    const huge = applyBudget(
      [{ path: 'a.md', status: 'ok', content: 'y'.repeat(PROJECT_CONTEXT_TOKEN_BUDGET * 8) }],
      PROJECT_CONTEXT_TOKEN_BUDGET,
    );
    expect(huge.specsRead[0]?.status).toBe('truncated');
    expect(huge.specsRead[0]!.tokens).toBeLessThanOrEqual(PROJECT_CONTEXT_TOKEN_BUDGET);
  });

  it('formatRunLogLine lists injected count, tokens and each skipped path', () => {
    expect(
      formatRunLogLine([
        { path: 'a.md', tokens: 10, status: 'used' },
        { path: 'b.md', tokens: 5, status: 'truncated' },
        { path: 'c.md', tokens: 0, status: 'skipped_missing' },
        { path: 'd.md', tokens: 0, status: 'over_budget' },
      ]),
    ).toBe('project context: 2 injected, ≈15 tokens; skipped: c.md (skipped_missing), d.md (over_budget)');
    expect(formatRunLogLine([{ path: 'a.md', tokens: 3, status: 'used' }])).toBe('project context: 1 injected, ≈3 tokens');
  });
});
