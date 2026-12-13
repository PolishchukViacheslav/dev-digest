import { describe, it, expect } from 'vitest';
import { RunTrace, DocAttachments, ProjectDocList } from '@devdigest/shared';

const baseTrace = {
  config: { agent: 'a', model: 'm' },
  stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0' },
  prompt_assembly: { system: 's', user: 'u' },
  tool_calls: [],
  raw_output: '',
  memory_pulled: [],
  log: [],
};

describe('project context contracts', () => {
  it('legacy string specs_read parses', () => {
    const t = RunTrace.parse({ ...baseTrace, specs_read: ['specs/a.md'] });
    expect(t.specs_read).toEqual(['specs/a.md']);
  });

  it('SpecRead entries parse', () => {
    const t = RunTrace.parse({
      ...baseTrace,
      specs_read: [{ path: 'docs/a.md', tokens: 12, status: 'truncated' }, 'old.md'],
    });
    expect(t.specs_read).toHaveLength(2);
    expect(
      RunTrace.safeParse({ ...baseTrace, specs_read: [{ path: 'a.md', tokens: 1, status: 'bogus' }] }).success,
    ).toBe(false);
  });

  it('DocAttachments rejects duplicates and 51 paths', () => {
    expect(DocAttachments.safeParse({ paths: ['a.md', 'b.md'] }).success).toBe(true);
    expect(DocAttachments.safeParse({ paths: ['a.md', 'a.md'] }).success).toBe(false);
    const many = Array.from({ length: 51 }, (_, i) => `docs/${i}.md`);
    expect(DocAttachments.safeParse({ paths: many }).success).toBe(false);
    expect(DocAttachments.safeParse({ paths: many.slice(0, 50) }).success).toBe(true);
    expect(DocAttachments.safeParse({ paths: [''] }).success).toBe(false);
  });

  it('ProjectDocList parses', () => {
    const list = ProjectDocList.parse({
      repo_id: 'r1',
      pattern: '**/{specs,docs,insights}/**/*.md',
      cloned: true,
      total_files: 1,
      total_tokens: 5,
      truncated: false,
      docs: [{ path: 'specs/a.md', type: 'specs', tokens: 5, status: 'ok', used_by: 2 }],
    });
    expect(list.docs[0]?.type).toBe('specs');
  });
});
