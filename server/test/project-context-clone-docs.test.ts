import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsCloneDocReader } from '../src/modules/project-context/infrastructure/clone-docs.js';

const EXCLUDE = ['node_modules'];
const isMd = (rel: string) => rel.endsWith('.md');

let base: string;
let root: string;
let outside: string;
const reader = new FsCloneDocReader();

async function put(rel: string, content: string | Buffer, dir = root) {
  const abs = join(dir, rel);
  await mkdir(join(abs, '..'), { recursive: true });
  await writeFile(abs, content);
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'pc-clone-'));
  root = join(base, 'clone');
  outside = join(base, 'outside');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
});
afterEach(() => rm(base, { recursive: true, force: true }));

describe('FsCloneDocReader.list', () => {
  it('lists only regular matching .md files: non-matching, excluded-dir, dot-dir and symlinked file/dir are skipped (default and custom predicate)', async () => {
    await put('docs/a.md', 'A');
    await put('README.md', 'R');
    await put('docs/notes.txt', 'x');
    await put('node_modules/pkg/x.md', 'x');
    await put('.github/y.md', 'x');
    await put('real/inner.md', 'in');
    await put('secret.md', 'S', outside);
    await symlink(join(outside, 'secret.md'), join(root, 'docs/link.md'));
    await symlink(outside, join(root, 'linkdir'));
    await put('linked.md', 'x', outside);

    const res = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 100 });
    expect(res.cloned).toBe(true);
    expect(res.docs.map((d) => d.path)).toEqual(['README.md', 'docs/a.md', 'real/inner.md']);
    expect(res.docs[0]).toEqual({ path: 'README.md', status: 'ok', tokens: 1 });
    expect(res.total).toBe(3);

    const custom = await reader.list(root, {
      match: (rel) => rel.startsWith('docs/'),
      excludeDirs: EXCLUDE,
      limit: 100,
    });
    expect(custom.docs.map((d) => d.path)).toEqual(['docs/a.md', 'docs/notes.txt']);
  });

  it('missing root → cloned false', async () => {
    const res = await reader.list(join(base, 'nope'), { match: isMd, excludeDirs: EXCLUDE, limit: 10 });
    expect(res).toEqual({ cloned: false, total: 0, docs: [] });
  });

  it('limit keeps the first N in path order and reports the full total', async () => {
    for (const n of ['d', 'b', 'a', 'c', 'e']) await put(`${n}.md`, n);
    const res = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 2 });
    expect(res.docs.map((d) => d.path)).toEqual(['a.md', 'b.md']);
    expect(res.total).toBe(5);
  });

  it('flags oversize and non-UTF-8 documents without content', async () => {
    await put('big.md', Buffer.alloc(2 * 1024 * 1024 + 1, 97));
    await put('bad.md', Buffer.from([0xff, 0xfe, 0x41]));
    const res = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 10 });
    expect(res.docs).toEqual([
      { path: 'bad.md', status: 'unreadable', tokens: null },
      { path: 'big.md', status: 'too_large', tokens: null },
    ]);
  });

  it('listing entries carry the token estimate (ceil chars/4) and never the text', async () => {
    await put('docs/a.md', 'abcdefghi');
    const res = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 10 });
    expect(res.docs).toEqual([{ path: 'docs/a.md', status: 'ok', tokens: 3 }]);
    expect(res.docs[0]).not.toHaveProperty('content');
  });

  it('stops walking at the entry cap and flags the listing as truncated', async () => {
    for (let i = 0; i < 10; i++) await put(`docs/f${i}.md`, 'x');
    const capped = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 100, maxEntries: 5 });
    expect(capped.walkTruncated).toBe(true);
    expect(capped.total).toBeLessThan(10);
    const full = await reader.list(root, { match: isMd, excludeDirs: EXCLUDE, limit: 100 });
    expect(full.walkTruncated).toBe(false);
    expect(full.total).toBe(10);
  });
});

describe('FsCloneDocReader.read / check', () => {
  it('read refuses traversal, absolute, symlink-to-outside, in-clone symlink, > 2 MB (too_large) and non-UTF-8 (unreadable); ENOENT → missing', async () => {
    await put('docs/ok.md', 'héllo');
    await put('secret.md', 'S', outside);
    await symlink(join(outside, 'secret.md'), join(root, 'docs/out.md'));
    await symlink(join(root, 'docs/ok.md'), join(root, 'docs/in.md'));
    await symlink(outside, join(root, 'docs/dir'));
    await put('docs/big.md', Buffer.alloc(2 * 1024 * 1024 + 1, 97));
    await put('docs/edge.md', Buffer.alloc(2 * 1024 * 1024, 97));
    await put('docs/bad.md', Buffer.from([0xc3, 0x28]));

    expect(await reader.read(root, 'docs/ok.md')).toEqual({ status: 'ok', content: 'héllo' });
    expect((await reader.read(root, 'docs/edge.md')).status).toBe('ok');

    for (const rel of [
      '../outside/secret.md',
      'docs/../../outside/secret.md',
      join(outside, 'secret.md'),
      'docs/out.md',
      'docs/in.md',
      'docs/dir/secret.md',
      'docs',
      '',
      'docs/\0x.md',
    ]) {
      expect(await reader.read(root, rel), rel).toEqual({ status: 'unreadable', content: null });
    }
    expect(await reader.read(root, 'docs/big.md')).toEqual({ status: 'too_large', content: null });
    expect(await reader.read(root, 'docs/bad.md')).toEqual({ status: 'unreadable', content: null });
    expect(await reader.read(root, 'docs/gone.md')).toEqual({ status: 'missing', content: null });

    expect(await reader.check(root, 'docs/ok.md')).toBe('ok');
    expect(await reader.check(root, 'docs/out.md')).toBe('unreadable');
    expect(await reader.check(root, 'docs/big.md')).toBe('too_large');
    expect(await reader.check(root, 'docs/gone.md')).toBe('missing');
  });
});
