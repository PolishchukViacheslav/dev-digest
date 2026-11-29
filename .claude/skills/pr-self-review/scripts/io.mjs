// I/O helpers shared by the pr-self-review CLIs: git calls, file content per diff mode, small fs utils.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Runs git in `cwd`; returns stdout. Throws unless the exit status is in `ok` (default [0]). */
export function git(args, { cwd = process.cwd(), ok = [0] } = {}) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (!ok.includes(r.status)) throw new Error(`git ${args.join(' ')} failed (${r.status}): ${(r.stderr || '').trim()}`);
  return r.stdout;
}

export const tryGit = (args, opts) => {
  try {
    return git(args, opts).trim();
  } catch {
    return null;
  }
};

/**
 * Returns a cached `readLines(path)` for the version of each file the review is about:
 * staged mode → the index (`git show :path`), branch mode → the working tree. Missing → null.
 */
export function contentReader(mode, root) {
  const cache = new Map();
  return (path) => {
    if (cache.has(path)) return cache.get(path);
    let text = null;
    try {
      text = mode === 'staged' ? git(['show', `:${path}`], { cwd: root }) : readFileSync(join(root, path), 'utf8');
    } catch {
      text = null;
    }
    const lines = text === null ? null : text.split('\n');
    cache.set(path, lines);
    return lines;
  };
}

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

export function writeFile(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export const safeRead = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

/** Minimal argv parser: --flag, --key value (keys listed in `withValue`), the rest are positionals. */
export function parseArgs(argv, withValue = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) out._.push(a);
    else if (withValue.includes(a.slice(2))) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = true;
  }
  return out;
}

/** Single-quoted shell literal, safe for `eval`. */
export const shq = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
