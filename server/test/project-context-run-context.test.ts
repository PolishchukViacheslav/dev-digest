import { describe, expect, it } from 'vitest';
import { PROJECT_CONTEXT_TOKEN_BUDGET } from '@devdigest/shared';
import { NotFoundError } from '../src/platform/errors.js';
import { MAX_RUN_DOC_PATHS, RunContextService } from '../src/modules/project-context/run-context.service.js';
import type {
  AgentAttachmentContext,
  CloneDocReader,
  CloneReadResult,
  ProjectContextRepo,
} from '../src/modules/project-context/ports.js';

const PATTERN = '**/{specs,docs,insights}/**/*.md';

function build(opts: {
  agents?: Record<string, AgentAttachmentContext>;
  files?: Record<string, CloneReadResult>;
  throwOn?: string[];
  repo?: ProjectContextRepo | undefined;
}) {
  const reader: CloneDocReader = {
    list: async () => ({ cloned: true, total: 0, docs: [] }),
    check: async () => 'ok',
    read: async (_root, rel) => {
      if (opts.throwOn?.includes(rel)) throw new Error('disk on fire');
      return opts.files?.[rel] ?? { status: 'missing', content: null };
    },
  };
  return new RunContextService({
    attachments: { agentContext: async (_w, id) => opts.agents?.[id] },
    repos: { findRepo: async () => ('repo' in opts ? opts.repo : { id: 'r1', clonePath: '/clone' }) },
    reader,
    pattern: PATTERN,
  });
}
const ok = (content: string): CloneReadResult => ({ status: 'ok', content });
const agent = (paths: string[], skills: AgentAttachmentContext['skills'] = []): AgentAttachmentContext => ({
  paths,
  skills,
});

describe('RunContextService.resolveForRun', () => {
  it('a throwing attachment store → no docs, empty specsRead and a reason line, never throws', async () => {
    const svc = new RunContextService({
      attachments: {
        agentContext: async () => {
          throw new Error('db down');
        },
      },
      repos: { findRepo: async () => ({ id: 'r1', clonePath: '/clone' }) },
      reader: { list: async () => ({ cloned: true, total: 0, docs: [] }), check: async () => 'ok', read: async () => ({ status: 'missing', content: null }) },
      pattern: PATTERN,
    });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' });
    expect(res.docs).toEqual([]);
    expect(res.specsRead).toEqual([]);
    expect(res.logLine).toBe('project context: attachments could not be read — db down');
  });

  it('no attachments → empty result and no log line', async () => {
    const svc = build({ agents: { a: agent([]) } });
    expect(await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' })).toEqual({
      docs: [],
      specsRead: [],
      logLine: null,
      capLogLine: null,
    });
  });

  it('no clone → all skipped_missing', async () => {
    const svc = build({ agents: { a: agent(['docs/a.md', 'docs/b.md']) } });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: null });
    expect(res.docs).toEqual([]);
    expect(res.specsRead.map((s) => s.status)).toEqual(['skipped_missing', 'skipped_missing']);
    expect(res.logLine).toContain('0 injected');
  });

  it('pattern no longer matches → unreadable, without touching the reader', async () => {
    const svc = build({ agents: { a: agent(['README.md', 'docs/a.md']) }, files: { 'docs/a.md': ok('# a') } });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' });
    expect(res.specsRead).toEqual([
      { path: 'README.md', tokens: 0, status: 'unreadable' },
      { path: 'docs/a.md', tokens: 1, status: 'used' },
    ]);
    expect(res.docs).toEqual([{ path: 'docs/a.md', content: '# a' }]);
  });

  it('budget statuses flow into specsRead in prompt order (agent first, then enabled skills)', async () => {
    const big = 'x'.repeat(PROJECT_CONTEXT_TOKEN_BUDGET * 4 + 100);
    const svc = build({
      agents: {
        a: agent(['docs/own.md'], [
          { id: 's1', name: 'off', enabled: false, paths: ['docs/off.md'] },
          { id: 's2', name: 'on', enabled: true, paths: ['docs/big.md', 'docs/own.md', 'docs/late.md', 'docs/gone.md'] },
        ]),
      },
      files: {
        'docs/own.md': ok('own'),
        'docs/big.md': ok(big),
        'docs/late.md': ok('late'),
        'docs/off.md': ok('off'),
      },
    });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' });
    expect(res.specsRead.map((s) => [s.path, s.status])).toEqual([
      ['docs/own.md', 'used'],
      ['docs/big.md', 'truncated'],
      ['docs/late.md', 'over_budget'],
      ['docs/gone.md', 'skipped_missing'],
    ]);
    expect(res.docs.map((d) => d.path)).toEqual(['docs/own.md', 'docs/big.md']);
    expect(res.logLine).toMatch(/^project context: 2 injected, ≈\d+ tokens; skipped: docs\/late\.md \(over_budget\)/);
  });

  it('a reader error never throws', async () => {
    const svc = build({
      agents: { a: agent(['docs/a.md', 'docs/b.md']) },
      files: { 'docs/b.md': ok('b') },
      throwOn: ['docs/a.md'],
    });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' });
    expect(res.specsRead.map((s) => s.status)).toEqual(['unreadable', 'used']);
  });

  it('caps at 100 distinct paths across agent and several skills and logs one line for the rest', async () => {
    const mk = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `docs/${prefix}${i}.md`);
    const files: Record<string, CloneReadResult> = {};
    for (const p of [...mk('a', 40), ...mk('s', 50), ...mk('t', 50)]) files[p] = ok('x');
    const svc = build({
      agents: {
        a: agent(mk('a', 40), [
          { id: 's1', name: 's1', enabled: true, paths: [...mk('s', 50), 'docs/a0.md'] },
          { id: 's2', name: 's2', enabled: true, paths: mk('t', 50) },
        ]),
      },
      files,
    });
    const res = await svc.resolveForRun({ workspaceId: 'w', agentId: 'a', clonePath: '/clone' });
    expect(MAX_RUN_DOC_PATHS).toBe(100);
    expect(res.specsRead).toHaveLength(100);
    expect(new Set(res.specsRead.map((s) => s.path)).size).toBe(100);
    expect(res.specsRead[99]!.path).toBe('docs/t9.md');
    expect(res.capLogLine).toBe('project context: 40 path(s) over the 100-path cap — not read');
  });
});

describe('RunContextService facade helpers', () => {
  const agents = {
    a1: agent(['docs/a.md'], [{ id: 's', name: 's', enabled: true, paths: ['docs/s.md', 'docs/a.md'] }]),
    a2: agent(['docs/b.md', 'docs/s.md']),
  };

  it('resolveDocsForAgents: ordered, deduped across agents, unknown agents skipped', async () => {
    const svc = build({ agents });
    expect(await svc.resolveDocsForAgents('w', ['a1', 'nope', 'a2'], 'r1')).toEqual([
      'docs/a.md',
      'docs/s.md',
      'docs/b.md',
    ]);
  });

  it('readDocs returns path, content, status and tokens like a run; unknown repo is 404', async () => {
    const svc = build({ files: { 'docs/a.md': ok('hello'), 'docs/bin.md': { status: 'unreadable', content: null } } });
    const out = await svc.readDocs('w', 'r1', ['docs/a.md', 'docs/a.md', 'docs/bin.md', 'docs/none.md']);
    expect(out).toEqual([
      { path: 'docs/a.md', content: 'hello', status: 'used', tokens: 2 },
      { path: 'docs/bin.md', content: null, status: 'unreadable', tokens: 0 },
      { path: 'docs/none.md', content: null, status: 'skipped_missing', tokens: 0 },
    ]);
    await expect(build({ repo: undefined }).readDocs('w', 'x', ['docs/a.md'])).rejects.toBeInstanceOf(NotFoundError);
  });
});
