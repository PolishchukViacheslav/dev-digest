import { MAX_HUNK_HEADER_CHARS, MAX_HUNKS_PER_FILE, MAX_OUTLINE_FILES } from '../constants.js';

/**
 * Changed-files outline for the intent classifier: each file's path, +/- counts
 * and its `@@ … @@ <context>` hunk headers — nothing else. This is the "diff
 * bodies are never sent" guarantee: added, removed and context lines are
 * counted, never retained.
 */

export interface OutlineFile {
  path: string;
  additions: number;
  deletions: number;
  hunkHeaders: string[];
  omittedHunks: number;
}

function newFile(path: string): OutlineFile {
  return { path, additions: 0, deletions: 0, hunkHeaders: [], omittedHunks: 0 };
}

function addHunk(file: OutlineFile, line: string): void {
  if (file.hunkHeaders.length < MAX_HUNKS_PER_FILE) {
    file.hunkHeaders.push(line.slice(0, MAX_HUNK_HEADER_CHARS));
  } else {
    file.omittedHunks += 1;
  }
}

/** Outline from a raw unified diff (`git diff` output). */
export function outlineFromRawDiff(raw: string): OutlineFile[] {
  const files: OutlineFile[] = [];
  let current: OutlineFile | undefined;
  let inHunk = false;
  for (const line of raw.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const idx = line.lastIndexOf(' b/');
      current = newFile(idx >= 0 ? line.slice(idx + 3) : line.slice('diff --git '.length));
      files.push(current);
      inHunk = false;
      continue;
    }
    if (!current) continue;
    if (line.startsWith('@@')) {
      inHunk = true;
      addHunk(current, line);
      continue;
    }
    if (!inHunk) {
      // File header block: `+++ b/<path>` is the authoritative new path.
      if (line.startsWith('+++ b/')) current.path = line.slice('+++ b/'.length);
      continue;
    }
    if (line.startsWith('+')) current.additions += 1;
    else if (line.startsWith('-')) current.deletions += 1;
  }
  return files;
}

/** Outline from per-file patches (GitHub `PrDetail.files[].patch` / stored `pr_files`). */
export function outlineFromPatches(
  files: { path: string; additions: number; deletions: number; patch?: string | null }[],
): OutlineFile[] {
  return files.map((f) => {
    const out: OutlineFile = { ...newFile(f.path), additions: f.additions, deletions: f.deletions };
    for (const line of (f.patch ?? '').split('\n')) {
      if (line.startsWith('@@')) addHunk(out, line);
    }
    return out;
  });
}

/** Render the outline as prompt text; `files`/`hunks` are totals (incl. omitted). */
export function renderOutline(files: OutlineFile[]): { text: string; files: number; hunks: number } {
  const lines: string[] = [];
  let hunks = 0;
  files.forEach((f, i) => {
    hunks += f.hunkHeaders.length + f.omittedHunks;
    if (i >= MAX_OUTLINE_FILES) return;
    lines.push(`${f.path} (+${f.additions} −${f.deletions})`);
    for (const h of f.hunkHeaders) lines.push(`  ${h}`);
    if (f.omittedHunks > 0) lines.push(`  (+${f.omittedHunks} more hunks)`);
  });
  if (files.length > MAX_OUTLINE_FILES) lines.push(`(+${files.length - MAX_OUTLINE_FILES} more files)`);
  return { text: lines.join('\n'), files: files.length, hunks };
}
