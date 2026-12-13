import type { ExpectationLike, FrozenInputLike } from './types.js';

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** New-side line numbers of `+` lines (not context lines) of `file` in a unified diff. */
export function addedLines(diff: string, file: string): Set<number> {
  const out = new Set<number>();
  const lines = diff.split('\n');
  let inFile = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith('diff --git ')) {
      inFile = false;
      i++;
      continue;
    }
    if (line.startsWith('+++ ')) {
      inFile = line.slice(4).split('\t')[0] === `b/${file}`;
      i++;
      continue;
    }
    const m = HUNK_RE.exec(line);
    if (!m) {
      i++;
      continue;
    }
    let oldLeft = m[2] === undefined ? 1 : Number(m[2]);
    let newLeft = m[4] === undefined ? 1 : Number(m[4]);
    let newNo = Number(m[3]);
    i++;
    // Counts from the header bound the hunk, so a '+++' text inside it is not read as a header.
    while (i < lines.length && (oldLeft > 0 || newLeft > 0)) {
      const l = lines[i]!;
      const c = l[0];
      if (c === '+') {
        if (inFile) out.add(newNo);
        newNo++;
        newLeft--;
      } else if (c === '-') {
        oldLeft--;
      } else if (c === ' ' || l === '') {
        newNo++;
        newLeft--;
        oldLeft--;
      }
      // '\ No newline at end of file' and anything else: no line consumed.
      i++;
    }
  }
  return out;
}

export type ExpectationField = 'expectation.file' | 'expectation.end_line' | 'expectation.start_line';
export type ExpectationCheck = { ok: true } | { ok: false; field: ExpectationField; reason: string };

export function validateExpectationAgainstInput(
  e: ExpectationLike,
  input: Pick<FrozenInputLike, 'diff' | 'files'>,
): ExpectationCheck {
  if (!input.files.includes(e.file)) {
    return { ok: false, field: 'expectation.file', reason: 'The file is not one of the case files.' };
  }
  if (e.start_line < 1) {
    return { ok: false, field: 'expectation.start_line', reason: 'start_line must be at least 1.' };
  }
  if (e.end_line < e.start_line) {
    return { ok: false, field: 'expectation.end_line', reason: 'end_line must not be before start_line.' };
  }
  const added = addedLines(input.diff, e.file);
  for (let n = e.start_line; n <= e.end_line; n++) {
    if (added.has(n)) return { ok: true };
  }
  return {
    ok: false,
    field: 'expectation.start_line',
    reason: 'The range touches no changed (added) line of the fragment.',
  };
}
