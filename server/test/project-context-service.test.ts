import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { FsCloneDocReader } from '../src/modules/project-context/infrastructure/clone-docs.js';
import { DEFAULT_DOC_PATTERN } from '../src/modules/project-context/constants.js';
import type { RepoLookup, UsageReader } from '../src/modules/project-context/ports.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';

const WS = 'ws1';
const REPO = 'repo1';

let root: string;
let cloned = true;

const repos: RepoLookup = {
  findRepo: async (ws, id) =>
    ws === WS && id === REPO ? { id, clonePath: cloned ? root : null } : undefined,
};
const noUsage: UsageReader = { snapshot: async () => ({ agents: [], skills: [], links: [] }) };

const make = (over: { pattern?: string; usage?: UsageReader } = {}) =>
  new ProjectContextService({
    repos,
    reader: new FsCloneDocReader(),
    usage: over.usage ?? noUsage,
    pattern: over.pattern ?? DEFAULT_DOC_PATTERN,
  });

async function put(rel: string, content: string | Buffer): Promise<void> {
  const abs = join(root, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

beforeEach(async () => {
  cloned = true;
  root = await mkdtemp(join(tmpdir(), 'pc-service-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('ProjectContextService.listDocs', () => {
  it('uses the configured pattern and reports cloned=false without a clone', async () => {
    await put('docs/a.md', '# a');
    await put('notes/b.md', '# b');
    const custom = await make({ pattern: 'notes/**/*.md' }).listDocs(WS, REPO);
    expect(custom.pattern).toBe('notes/**/*.md');
    expect(custom.docs.map((d) => d.path)).toEqual(['notes/b.md']);
    const dflt = await make().listDocs(WS, REPO);
    expect(dflt.docs.map((d) => d.path)).toEqual(['docs/a.md']);

    cloned = false;
    const none = await make().listDocs(WS, REPO);
    expect(none).toMatchObject({ cloned: false, total_files: 0, truncated: false, docs: [] });
    await rm(root, { recursive: true, force: true });
    cloned = true; // clone path set but directory gone
    expect((await make().listDocs(WS, REPO)).cloned).toBe(false);
  });

  it('1,001 docs -> first 1,000 in path order, truncated, total 1,001', async () => {
    for (let i = 0; i < 1001; i++) await put(`docs/d${String(i).padStart(4, '0')}.md`, 'x');
    const list = await make().listDocs(WS, REPO);
    expect(list.total_files).toBe(1001);
    expect(list.truncated).toBe(true);
    expect(list.docs).toHaveLength(1000);
    expect(list.docs[0]?.path).toBe('docs/d0000.md');
    expect(list.docs[999]?.path).toBe('docs/d0999.md');
  });

  it('list results carry tokens and no document text', async () => {
    await put('docs/a.md', 'abcdefgh');
    const list = await make().listDocs(WS, REPO);
    expect(list.docs[0]).toMatchObject({ path: 'docs/a.md', tokens: 2 });
    expect(JSON.stringify(list)).not.toContain('abcdefgh');
    expect(list.docs[0]).not.toHaveProperty('content');
  });

  it('refresh re-reads the clone: a file added between two calls appears', async () => {
    await put('docs/a.md', '# a');
    const svc = make();
    expect((await svc.listDocs(WS, REPO)).docs).toHaveLength(1);
    await put('specs/b.md', '# b');
    expect((await svc.listDocs(WS, REPO)).docs.map((d) => d.path)).toEqual(['docs/a.md', 'specs/b.md']);
  });

  it('fills used_by from the usage snapshot', async () => {
    await put('docs/a.md', '# a');
    const usage: UsageReader = {
      snapshot: async () => ({
        agents: [{ id: 'ag1', paths: ['docs/a.md'] }],
        skills: [{ id: 's1', enabled: true, paths: ['docs/a.md'] }],
        links: [{ agentId: 'ag2', skillId: 's1' }],
      }),
    };
    expect((await make({ usage }).listDocs(WS, REPO)).docs[0]?.used_by).toBe(2);
  });

  it('answers 404 for a repo outside the workspace', async () => {
    await expect(make().listDocs('other', REPO)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('list of 1,000 docs / <= 20 MB finishes under 1,000 ms', async () => {
    const body = 'x'.repeat(20 * 1024);
    for (let i = 0; i < 1000; i++) await put(`docs/p${String(i).padStart(4, '0')}.md`, body);
    const t0 = performance.now();
    const list = await make().listDocs(WS, REPO);
    const ms = performance.now() - t0;
    expect(list.docs).toHaveLength(1000);
    expect(ms).toBeLessThan(1000);
  });
});

describe('ProjectContextService.getDocContent', () => {
  it('preview: invalid path -> 422, vanished -> 404, unreadable -> 422', async () => {
    await put('docs/ok.md', '# hello');
    await put('docs/bad.md', Buffer.from([0xff, 0xfe, 0xfd]));
    const svc = make();
    const ok = await svc.getDocContent(WS, REPO, 'docs/ok.md');
    expect(ok).toMatchObject({ path: 'docs/ok.md', type: 'docs', content: '# hello' });
    expect(ok.tokens).toBeGreaterThan(0);

    for (const bad of ['../etc/passwd.md', '/abs/docs/x.md', 'docs/x.txt', 'src/a.md', 'DOCS/ok.md']) {
      await expect(svc.getDocContent(WS, REPO, bad)).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(svc.getDocContent(WS, REPO, 'docs/gone.md')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getDocContent(WS, REPO, 'docs/bad.md')).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.getDocContent('other', REPO, 'docs/ok.md')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('ProjectContextService.validatePaths', () => {
  it('reports every path the strict reader refuses, after the tenant check', async () => {
    await put('docs/ok.md', '# ok');
    await put('docs/bad.md', Buffer.from([0xff, 0xfe]));
    const problems = await make().validatePaths(WS, REPO, ['docs/ok.md', 'docs/bad.md', 'docs/gone.md', 'src/a.md']);
    expect(problems).toEqual([
      { path: 'docs/bad.md', reason: 'unreadable' },
      { path: 'docs/gone.md', reason: 'missing' },
      { path: 'src/a.md', reason: 'not_a_document' },
    ]);
    await expect(make().validatePaths('other', REPO, ['docs/ok.md'])).rejects.toBeInstanceOf(NotFoundError);
  });
});
