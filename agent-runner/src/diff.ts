import type { UnifiedDiff, DiffHunk } from '@devdigest/shared';

/**
 * The exact files DevDigest itself commits to a target repository (the export / update PR), dropped
 * from the diff BEFORE review:
 *
 *  - `.devdigest/runner/**` — the ncc runner bundle, a minified megafile. GitHub rejects an inline
 *    comment on it with 422 "diff too large" and, because a review is all-or-nothing, fails the
 *    ENTIRE review; it only ever appears in the export/update PR, which would never post otherwise.
 *  - the manifest (`.devdigest/agents/<slug>.yaml`), the skills (`.devdigest/skills/<slug>.md`) and
 *    `.devdigest/memory.jsonl` — exported configuration, not the repository's code.
 *  - the generated CI file of each target: `.github/workflows/devdigest-review.yml`,
 *    `.circleci/config.yml`, `Jenkinsfile` and `.devdigest/run-review.sh`.
 *
 * Nothing else is dropped: any other workflow, and any path that merely CONTAINS `.devdigest/`
 * (`src/a b/.devdigest/p.js`), stays in the review, so a PR cannot hide code behind those names.
 *
 * Stripping them from the RAW diff (not just the parsed file list) matters: single-pass review
 * feeds `diff.raw` straight to the model (`reviewer-core/review/run.ts`), so filtering only `files`
 * would still spend tokens on — and let the model cite — the ignored paths.
 */
export const GENERATED_FILES = [
  '.devdigest/memory.jsonl',
  '.devdigest/run-review.sh',
  '.github/workflows/devdigest-review.yml',
  '.circleci/config.yml',
  'Jenkinsfile',
] as const;

/** The runner bundle: every file under this directory. */
const RUNNER_DIR = '.devdigest/runner/';
/** Exported manifests and skills: direct children of these directories with these extensions. */
const GENERATED_CHILDREN: ReadonlyArray<{ dir: string; ext: RegExp }> = [
  { dir: '.devdigest/agents/', ext: /\.ya?ml$/ },
  { dir: '.devdigest/skills/', ext: /\.md$/ },
];

/** True for a repo-relative path DevDigest generates (see GENERATED_FILES). Exact matches only. */
export function isGeneratedPath(path: string): boolean {
  if ((GENERATED_FILES as readonly string[]).includes(path)) return true;
  if (path.startsWith(RUNNER_DIR) && path.length > RUNNER_DIR.length) return true;
  return GENERATED_CHILDREN.some(({ dir, ext }) => {
    if (!path.startsWith(dir)) return false;
    const name = path.slice(dir.length);
    return name.length > 0 && !name.includes('/') && ext.test(name);
  });
}

/**
 * The path of a `--- ` / `+++ ` file line, or null for `/dev/null`. Git appends a TAB to these lines
 * when the path contains a space, and C-quotes paths with special characters or non-ASCII bytes;
 * a quoted path is decoded. `prefix` is the side's `a/` or `b/`.
 */
export function fileLinePath(line: string, prefix: 'a/' | 'b/'): string | null {
  let rest = line.slice(4);
  if (rest.endsWith('\t')) rest = rest.slice(0, -1);
  if (rest === '/dev/null') return null;
  if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) rest = unquoteCPath(rest.slice(1, -1));
  return rest.startsWith(prefix) ? rest.slice(prefix.length) : rest;
}

/** Decode git's C-style path quoting: backslash escapes and octal byte escapes (UTF-8). */
function unquoteCPath(quoted: string): string {
  const bytes: number[] = [];
  const named: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };
  for (let i = 0; i < quoted.length; i++) {
    const ch = quoted[i]!;
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf-8'));
      continue;
    }
    const next = quoted[i + 1] ?? '';
    const octal = /^[0-7]{3}/.exec(quoted.slice(i + 1, i + 4));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else if (next in named) {
      bytes.push(named[next]!);
      i += 1;
    } else {
      bytes.push(92);
    }
  }
  return Buffer.from(bytes).toString('utf-8');
}

/**
 * Remove whole `diff --git` sections of generated files from a raw unified diff, keeping the raw
 * text and the later-parsed file list consistent. A section's path is read from its `+++ b/<path>`
 * line (the `--- a/<path>` line for a deletion), never from the `diff --git a/… b/…` header, which
 * is ambiguous when a path contains ` b/`. A section without file lines (binary, mode-only) is kept.
 */
export function stripIgnoredFiles(raw: string): string {
  const lines = raw.split('\n');
  const kept: string[] = [];
  let section: string[] = [];

  const flush = () => {
    if (section.length > 0 && !isGeneratedPath(sectionPath(section) ?? '')) kept.push(...section);
    section = [];
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) flush();
    section.push(line);
  }
  flush();
  return kept.join('\n');
}

/** The new-side path of one file section (old side for a deletion); null when it has no file lines. */
function sectionPath(section: string[]): string | null {
  let oldPath: string | null = null;
  for (const line of section) {
    if (line.startsWith('@@')) break; // file lines come before the first hunk
    if (line.startsWith('--- ')) oldPath = fileLinePath(line, 'a/');
    else if (line.startsWith('+++ ')) return fileLinePath(line, 'b/') ?? oldPath;
  }
  return null;
}

/**
 * Minimal unified-diff parser — a self-contained agent-runner copy of the
 * server's `git/diff-parser.ts` (not importable here: it lives outside this
 * package's owned paths and the bundle must stay self-contained, importing
 * nothing from `node_modules/@devdigest/*` or sibling packages at runtime).
 * Produces the exact `UnifiedDiff` shape the citation-grounding gate
 * (`groundFindings`, reviewer-core) needs: per-file hunks + the set of
 * new-side line numbers each hunk covers.
 *
 * Handles standard unified diff output as returned by GitHub's
 * `Accept: application/vnd.github.v3.diff` PR endpoint:
 *   diff --git a/path b/path
 *   --- a/path
 *   +++ b/path
 *   @@ -oldStart,oldLines +newStart,newLines @@
 */
export function parseUnifiedDiff(raw: string): UnifiedDiff {
  const files: UnifiedDiff['files'] = [];
  const lines = raw.split('\n');
  // A diff string that ends with a trailing newline (the overwhelmingly common
  // case — `git diff`/GitHub's diff endpoint always terminate the last line)
  // produces one extra empty element from `split('\n')`. Without dropping it,
  // that phantom "line" gets counted as a context line, over-extending the
  // last hunk's new-side line coverage by one — which would make the
  // citation-grounding gate too lenient (accepting a finding one line past
  // the real hunk).
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  let current: UnifiedDiff['files'][number] | null = null;
  let hunk: DiffHunk | null = null;
  let newLineCursor = 0;

  const flushHunk = () => {
    if (current && hunk) current.hunks.push(hunk);
    hunk = null;
  };
  const flushFile = () => {
    flushHunk();
    if (current) files.push(current);
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      flushFile();
      current = { path: '', additions: 0, deletions: 0, hunks: [] };
      continue;
    }
    if (line.startsWith('+++ ')) {
      if (!current) current = { path: '', additions: 0, deletions: 0, hunks: [] };
      current.path = fileLinePath(line, 'b/') ?? current.path;
      continue;
    }
    if (line.startsWith('--- ')) continue;
    const hh = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hh) {
      flushHunk();
      const newStart = Number(hh[3]);
      const newLines = hh[4] ? Number(hh[4]) : 1;
      hunk = {
        file: current?.path ?? '',
        oldStart: Number(hh[1]),
        oldLines: hh[2] ? Number(hh[2]) : 1,
        newStart,
        newLines,
        newLineNumbers: [],
      };
      newLineCursor = newStart;
      continue;
    }
    if (!current || !hunk) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      current.additions++;
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      current.deletions++;
      // deletion: no new-side line consumed
    } else {
      // context line: advances new-side cursor and counts as covered
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
    }
  }
  flushFile();

  return { raw, files: files.filter((f) => f.path) };
}
