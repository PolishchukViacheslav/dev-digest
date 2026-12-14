/** Manual case input (A19): normalise a pasted unified diff and derive its files. Pure. */
import { FRAGMENT_MAX_CHARS, MAX_CASE_FILES } from '../constants.js';
import { addedLines } from './expectation.js';

const HUNK_RE = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

function headerPath(raw: string, prefix: 'a/' | 'b/'): string {
  const p = (raw.split('\t')[0] ?? '').trim();
  return p === '/dev/null' || p.startsWith(prefix) ? p : `${prefix}${p}`;
}

/**
 * Walks a diff with hunk bounds from the `@@` counts, so a `--- `/`+++ ` text inside a hunk is never read as a header.
 * `onHeader` sees each `---`/`+++` pair outside a hunk; every other line goes to `onLine`.
 */
function walk(
  diff: string,
  onHeader: (oldRaw: string, newRaw: string) => void,
  onLine: (line: string, inHunk: boolean) => void,
): void {
  const lines = diff.split('\n');
  let oldLeft = 0;
  let newLeft = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (oldLeft > 0 || newLeft > 0) {
      const c = line[0];
      if (c === '+') newLeft--;
      else if (c === '-') oldLeft--;
      else if (c === ' ' || line === '') {
        oldLeft--;
        newLeft--;
      }
      onLine(line, true);
      continue;
    }
    const next = lines[i + 1];
    if (line.startsWith('--- ') && next !== undefined && next.startsWith('+++ ')) {
      onHeader(line.slice(4), next.slice(4));
      i++;
      continue;
    }
    const m = HUNK_RE.exec(line);
    if (m) {
      oldLeft = m[1] === undefined ? 1 : Number(m[1]);
      newLeft = m[2] === undefined ? 1 : Number(m[2]);
    }
    onLine(line, false);
  }
}

/**
 * CRLF → LF; `---`/`+++` paths get their `a/`/`b/` prefixes; a file section without a `diff --git` line gets one
 * (the review engine's parser starts a file at that line).
 */
export function normalizeDiff(raw: string): string {
  const out: string[] = [];
  let gitHeader = false;
  walk(
    raw.replace(/\r\n?/g, '\n'),
    (oldRaw, newRaw) => {
      const a = headerPath(oldRaw, 'a/');
      const b = headerPath(newRaw, 'b/');
      if (!gitHeader) {
        const left = a === '/dev/null' ? `a/${b.slice(2)}` : a;
        const right = b === '/dev/null' ? `b/${a.slice(2)}` : b;
        out.push(`diff --git ${left} ${right}`);
      }
      out.push(`--- ${a}`, `+++ ${b}`);
      gitHeader = false;
    },
    (line, inHunk) => {
      if (!inHunk && line.startsWith('diff --git ')) gitHeader = true;
      out.push(line);
    },
  );
  return out.join('\n');
}

/** New-side paths of a normalised diff, in order, without duplicates (deleted files have none). */
export function filesInDiff(diff: string): string[] {
  const files: string[] = [];
  walk(
    diff,
    (_oldRaw, newRaw) => {
      const b = headerPath(newRaw, 'b/');
      if (b !== '/dev/null' && !files.includes(b.slice(2))) files.push(b.slice(2));
    },
    () => undefined,
  );
  return files;
}

export type ManualInputCheck =
  | { ok: true; input: { diff: string; files: string[]; pr: { title: string; description: string } } }
  | { ok: false; field: 'input.diff'; reason: string };

/** The frozen input of a manual case: normalised diff, files from its headers, PR text as typed. */
export function buildManualInput(draft: { diff: string; pr: { title: string; description: string } }): ManualInputCheck {
  const diff = normalizeDiff(draft.diff);
  if (diff.length > FRAGMENT_MAX_CHARS) {
    return { ok: false, field: 'input.diff', reason: `The diff is longer than ${FRAGMENT_MAX_CHARS} characters.` };
  }
  const files = filesInDiff(diff);
  if (files.length === 0) {
    return { ok: false, field: 'input.diff', reason: 'The diff has no file section (--- a/<path> and +++ b/<path> headers).' };
  }
  if (files.length > MAX_CASE_FILES) {
    return { ok: false, field: 'input.diff', reason: `The diff touches more than ${MAX_CASE_FILES} files.` };
  }
  if (files.every((f) => addedLines(diff, f).size === 0)) {
    return { ok: false, field: 'input.diff', reason: 'The diff adds no line (no hunk with a + line).' };
  }
  return { ok: true, input: { diff, files, pr: { title: draft.pr.title, description: draft.pr.description } } };
}
