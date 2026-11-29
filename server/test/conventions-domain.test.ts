import { describe, it, expect } from 'vitest';
import type { ConventionCandidate } from '@devdigest/shared';
import {
  buildConventionsSkill,
  configCandidatePaths,
  conventionsSkillName,
  evidenceRef,
  locateSnippet,
  ruleKey,
  truncateContent,
} from '../src/modules/conventions/domain.js';

const FILE = [
  "import { ok, err } from '../lib/result';",
  '',
  'export function handler(): Result<Item[], ApiError> {',
  '  const items = load();',
  '  return ok(items);',
  '}',
].join('\n');

describe('locateSnippet', () => {
  it('finds a verbatim snippet and returns its 1-based line range', () => {
    const got = locateSnippet(FILE, 'export function handler(): Result<Item[], ApiError> {\n  const items = load();');
    expect(got).toEqual({
      snippet: 'export function handler(): Result<Item[], ApiError> {\n  const items = load();',
      startLine: 3,
      endLine: 4,
    });
  });

  it('tolerates re-indentation, CRLF, code fences and HTML-escaped characters', () => {
    const got = locateSnippet(FILE, '```ts\r\n    const items = load();\r\n    return ok(items);\r\n```');
    expect(got?.startLine).toBe(4);
    expect(got?.endLine).toBe(5);
    expect(got?.snippet).toBe('const items = load();\nreturn ok(items);'); // real lines, common indent removed

    expect(locateSnippet(FILE, 'export function handler(): Result&lt;Item[], ApiError&gt; {')?.startLine).toBe(3);
  });

  it('returns null when the snippet is not in the file (paraphrase or invention)', () => {
    expect(locateSnippet(FILE, 'return ok(items)  // done')).toBeNull();
    expect(locateSnippet(FILE, 'const items = await load();')).toBeNull();
  });

  it('rejects trivial or empty snippets that would match anywhere', () => {
    expect(locateSnippet(FILE, '}')).toBeNull();
    expect(locateSnippet(FILE, '   \n  ')).toBeNull();
  });
});

describe('configCandidatePaths', () => {
  it('looks at the root and at each top-level folder of the samples', () => {
    const paths = configCandidatePaths(['client/src/a.tsx', 'server/src/b.ts', 'client/src/c.tsx', 'README.ts']);
    expect(paths).toContain('tsconfig.json');
    expect(paths).toContain('client/tsconfig.json');
    expect(paths).toContain('server/.eslintrc.json');
    expect(paths.filter((p) => p === 'client/tsconfig.json')).toHaveLength(1);
  });
});

describe('truncateContent', () => {
  it('cuts on a line boundary and flags it', () => {
    expect(truncateContent('aaaa\nbbbb\ncccc', 11)).toEqual({ content: 'aaaa\nbbbb', truncated: true });
    expect(truncateContent('short', 100)).toEqual({ content: 'short', truncated: false });
  });
});

describe('ruleKey', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(ruleKey('Use async/await, not .then()!')).toBe(ruleKey('use async await  not then'));
  });
});

function candidate(over: Partial<ConventionCandidate>): ConventionCandidate {
  return {
    id: 'c1',
    rule: 'Rule',
    evidence_path: 'src/a.ts',
    evidence_snippet: 'const a = 1;',
    confidence: 0.8,
    accepted: false,
    status: 'pending',
    category: null,
    evidence_start_line: 1,
    evidence_end_line: 1,
    created_at: '2026-11-29T20:00:00.000Z',
    ...over,
  };
}

describe('buildConventionsSkill', () => {
  const list = [
    candidate({ id: 'a1', rule: 'Errors go through toast with MESSAGES fallbacks', status: 'accepted', accepted: true, category: 'Error handling', evidence_path: 'src/ctx.jsx', evidence_start_line: 25, evidence_end_line: 25 }),
    candidate({ id: 'a2', rule: 'HTTP goes through the shared axios instance', status: 'accepted', accepted: true, category: 'api layer', evidence_path: 'src/api/index.js', evidence_start_line: 1, evidence_end_line: 3 }),
    candidate({ id: 'r1', rule: 'Auth token lives in localStorage', status: 'rejected', category: 'api layer' }),
    candidate({ id: 'p1', rule: 'Components use PascalCase folders', status: 'pending' }),
  ];

  it('includes accepted conventions only, grouped by category, with evidence refs', () => {
    const skill = buildConventionsSkill('acme/blog', list);
    expect(skill.name).toBe('repo-conventions');
    expect(skill.conventionIds).toEqual(['a1', 'a2']);
    expect(skill.body).toContain('## error handling');
    expect(skill.body).toContain('## api layer');
    expect(skill.body).toContain('Errors go through toast with MESSAGES fallbacks');
    expect(skill.body).toContain('`src/ctx.jsx:25`');
    expect(skill.body).toContain('`src/api/index.js:1-3`');
    expect(skill.body).not.toContain('Auth token lives in localStorage');
    expect(skill.body).not.toContain('PascalCase');
    expect(skill.description).toContain('2 house conventions');
  });

  it('formats evidence refs for single lines, ranges and unknown lines', () => {
    expect(evidenceRef({ evidence_path: 'a.ts', evidence_start_line: 4, evidence_end_line: 4 })).toBe('a.ts:4');
    expect(evidenceRef({ evidence_path: 'a.ts', evidence_start_line: 4, evidence_end_line: 9 })).toBe('a.ts:4-9');
    expect(evidenceRef({ evidence_path: 'a.ts', evidence_start_line: null, evidence_end_line: null })).toBe('a.ts');
  });
});

describe('conventionsSkillName', () => {
  const c = (category: string | null) => candidate({ category, status: 'accepted', accepted: true });
  it('uses repo-conventions for the whole accepted set or a mixed subset', () => {
    expect(conventionsSkillName([c('api layer'), c('naming')], 2)).toBe('repo-conventions');
    expect(conventionsSkillName([c('api layer'), c('naming')], 5)).toBe('repo-conventions');
  });
  it('names a single-category subset after its category', () => {
    expect(conventionsSkillName([c('Error Handling!')], 3)).toBe('repo-conventions-error-handling');
    expect(conventionsSkillName([c(null)], 3)).toBe('repo-conventions');
  });
});
