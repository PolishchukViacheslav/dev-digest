import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { MAX_CHECKOUT_FILE_BYTES } from '../../../platform/contained-read.js';
import type {
  CloneDocListing,
  CloneDocListOptions,
  CloneDocReader,
  CloneReadResult,
  CloneReadStatus,
} from '../ports.js';

const MISSING: CloneReadResult = { status: 'missing', content: null };
const UNREADABLE: CloneReadResult = { status: 'unreadable', content: null };

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** A well-formed repo-relative path: no empty, `.` or `..` segment, no NUL, not absolute. */
function isSafeRel(rel: string): boolean {
  if (!rel || rel.includes('\0') || isAbsolute(rel) || rel.includes('\\')) return false;
  return rel.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

async function readDoc(cloneRoot: string, rel: string): Promise<CloneReadResult> {
  if (!isSafeRel(rel)) return UNREADABLE;
  try {
    const realRoot = await realpath(cloneRoot);
    const real = await realpath(join(realRoot, ...rel.split('/')));
    // Any symlink on the path (or a case-folded spelling) makes the two differ.
    if (real !== join(realRoot, ...rel.split('/'))) return UNREADABLE;
    const info = await stat(real);
    if (!info.isFile()) return UNREADABLE;
    if (info.size > MAX_CHECKOUT_FILE_BYTES) return { status: 'too_large', content: null };
    const bytes = await readFile(real);
    if (bytes.byteLength > MAX_CHECKOUT_FILE_BYTES) return { status: 'too_large', content: null };
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return { status: 'ok', content };
    } catch {
      return UNREADABLE;
    }
  } catch (err) {
    return isMissing(err) ? MISSING : UNREADABLE;
  }
}

async function walk(
  root: string,
  opts: CloneDocListOptions,
): Promise<string[]> {
  const exclude = new Set(opts.excludeDirs);
  const found: string[] = [];
  const visit = async (abs: string, rel: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || exclude.has(entry.name)) continue;
        await visit(join(abs, entry.name), childRel);
      } else if (entry.isFile() && opts.match(childRel)) {
        found.push(childRel);
      }
    }
  };
  await visit(root, '');
  return found;
}

export class FsCloneDocReader implements CloneDocReader {
  async list(cloneRoot: string, opts: CloneDocListOptions): Promise<CloneDocListing> {
    let root: string;
    try {
      root = await realpath(cloneRoot);
      if (!(await stat(root)).isDirectory()) return { cloned: false, total: 0, docs: [] };
    } catch {
      return { cloned: false, total: 0, docs: [] };
    }
    // Plain code-unit order, so the result does not depend on the locale.
    const paths = (await walk(root, opts)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const docs: CloneDocListing['docs'] = [];
    for (const path of paths.slice(0, Math.max(0, opts.limit))) {
      const res = await readDoc(root, path);
      // A file that vanished between the walk and the read is not listed as a document.
      if (res.status === 'missing') continue;
      docs.push({
        path,
        status: res.status === 'ok' ? 'ok' : res.status === 'too_large' ? 'too_large' : 'unreadable',
        content: res.content,
      });
    }
    return { cloned: true, total: paths.length, docs };
  }

  read(cloneRoot: string, rel: string): Promise<CloneReadResult> {
    return readDoc(cloneRoot, rel);
  }

  async check(cloneRoot: string, rel: string): Promise<CloneReadStatus> {
    return (await readDoc(cloneRoot, rel)).status;
  }
}

