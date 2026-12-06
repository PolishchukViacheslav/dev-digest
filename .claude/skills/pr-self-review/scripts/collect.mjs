#!/usr/bin/env node
// pr-self-review step 1: collect the diff, route files to skills, write the manifest and per-chunk diffs.
//
//   node collect.mjs [--branch | --staged] [--base <ref>] [paths…]   → JSON summary on stdout
//   node collect.mjs --staged --shell                                 → PRSR_* variables for `eval` (hook.sh)
//   node collect.mjs --manifest <path>                                → summary of an existing manifest (headless)
//
// --branch (default): working tree + untracked files vs the merge-base with origin/main (what the PR would hold).
// --staged: the index vs HEAD (what `git commit` records).
// Output lives in $(git rev-parse --absolute-git-dir)/pr-self-review/<key>/; <key> hashes the diff, the mode
// and the rule files (FINGERPRINT_FILES), so an identical change under identical rules hits the cache.
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { FINGERPRINT_FILES, annotateDiff, buildChunks, formatRanges, parseUnifiedDiff, routeFile, sha256 } from './lib.mjs';
import { contentReader, git, parseArgs, readJson, safeRead, shq, tryGit, writeFile } from './io.mjs';

const KEEP_RUNS = 20;

function summarize(m) {
  return {
    headless: false,
    mode: m.mode,
    base: m.base,
    dir: m.dir,
    manifest: join(m.dir, 'manifest.json'),
    inScope: m.chunks.length > 0,
    cached: existsSync(join(m.dir, 'report.json')) && readJson(join(m.dir, 'report.json')).complete === true,
    chunks: m.chunks.map((c) => ({
      id: c.id,
      agent: c.agent,
      skill: c.skill,
      diff: c.diff,
      files: c.files.map((p) => {
        const f = m.files.find((x) => x.path === p);
        return { path: p, added: formatRanges(f.added), partial: f.partial || undefined };
      }),
    })),
    depcruise: join(m.dir, 'depcruise.json'),
    skipped: m.skipped.length,
    warnings: m.warnings,
  };
}

function printShell(s) {
  const vars = {
    PRSR_DIR: s.dir,
    PRSR_MANIFEST: s.manifest,
    PRSR_IN_SCOPE: s.inScope ? 1 : 0,
    PRSR_CACHED: s.cached ? 1 : 0,
    PRSR_CHUNKS: s.chunks.length,
  };
  for (const [k, v] of Object.entries(vars)) process.stdout.write(`${k}=${shq(v)}\n`);
}

function mergeBase(root) {
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    const b = tryGit(['merge-base', 'HEAD', ref], { cwd: root });
    if (b) return b;
  }
  return tryGit(['rev-parse', 'HEAD'], { cwd: root }) ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // empty tree
}

function prune(baseDir) {
  if (!existsSync(baseDir)) return;
  const dirs = readdirSync(baseDir)
    .map((name) => join(baseDir, name))
    .filter((p) => statSync(p).isDirectory())
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const old of dirs.slice(KEEP_RUNS)) rmSync(old, { recursive: true, force: true });
}

function collect(args) {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const gitDir = git(['rev-parse', '--absolute-git-dir']).trim();
  const mode = args.staged ? 'staged' : 'branch';
  const paths = args._.map((p) => relative(root, resolve(process.cwd(), p)) || '.');
  const diffFlags = ['-M', '--no-color', '--no-ext-diff', '-U3'];
  const read = contentReader(mode, root);
  const warnings = [];

  let base;
  let diffText;
  if (mode === 'staged') {
    base = 'HEAD';
    diffText = git(['diff', '--cached', ...diffFlags, '--', ...paths], { cwd: root });
  } else {
    base = args.base ?? mergeBase(root);
    diffText = git(['diff', base, ...diffFlags, '--', ...paths], { cwd: root });
    const untracked = git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...paths], { cwd: root }).split('\0').filter(Boolean);
    for (const p of untracked) {
      if (routeFile(p, () => (read(p) ?? []).join('\n')).length === 0) continue;
      diffText += git(['diff', '--no-index', ...diffFlags, '--', '/dev/null', p], { cwd: root, ok: [0, 1] });
    }
  }

  const files = parseUnifiedDiff(diffText);
  const unstaged = mode === 'staged' ? new Set(git(['diff', '--name-only', '-z'], { cwd: root }).split('\0').filter(Boolean)) : new Set();
  for (const f of files) {
    const reviewable = f.status !== 'D' && !f.binary && f.addedCount > 0;
    f.skills = reviewable ? routeFile(f.path, () => (read(f.path) ?? []).join('\n')) : [];
    f.partial = unstaged.has(f.path);
    if (f.skills.length && f.partial) {
      warnings.push(`${f.path} also has unstaged changes; reviewers read the working copy, so findings may not match what is committed`);
    }
  }
  const inScope = files.filter((f) => f.skills.length);
  const fingerprint = sha256(...FINGERPRINT_FILES.map((p) => safeRead(join(root, p))));
  const key = sha256(mode, inScope.map((f) => f.raw).join(''), fingerprint).slice(0, 16);
  const dir = join(gitDir, 'pr-self-review', key);

  const chunks = buildChunks(inScope).map((c) => {
    const diff = join(dir, `diff-${c.id}.txt`); // annotated with new-file line numbers, not an appliable patch
    if (!existsSync(diff)) writeFile(diff, c.files.map((p) => annotateDiff(inScope.find((f) => f.path === p).raw)).join(''));
    return { id: c.id, skill: c.skill, agent: c.agent, files: c.files, lines: c.lines, diff };
  });

  const manifest = {
    version: 1,
    tool: 'pr-self-review',
    mode,
    base,
    root,
    gitDir,
    key,
    dir,
    fingerprint,
    createdAt: new Date().toISOString(),
    files: inScope.map(({ raw, ...f }) => f),
    skipped: files.filter((f) => !f.skills.length).map((f) => f.path),
    chunks,
    warnings,
  };
  if (chunks.length) {
    writeFile(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    prune(join(gitDir, 'pr-self-review'));
  }
  return manifest;
}

function main() {
  const args = parseArgs(process.argv.slice(2), ['base', 'manifest']);
  let summary;
  if (args.manifest) {
    summary = { ...summarize(readJson(args.manifest)), headless: true };
  } else {
    summary = summarize(collect(args));
  }
  if (args.shell) printShell(summary);
  else process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`collect.mjs: ${err.message}\n`);
  process.exit(2);
}
