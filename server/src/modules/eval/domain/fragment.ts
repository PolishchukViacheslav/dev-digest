import {
  CASE_NAME_MAX,
  EXPECTATION_TITLE_MAX,
  FRAGMENT_MAX_CHARS,
  PR_DESCRIPTION_MAX,
  PR_TITLE_MAX,
} from '../constants.js';
import type { ExpectationType, FindingLike } from './types.js';

/** A `pr_files.patch` holds hunks only; add the headers a unified-diff parser needs. */
export function withFileHeaders(path: string, patch: string): string {
  if (patch.startsWith('diff --git ')) return patch;
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${patch}`;
}

/** The `diff --git` section of a raw multi-file diff whose `+++ b/` path is `path`, or null. */
export function extractFileDiff(rawGitDiff: string, path: string): string | null {
  const sections = rawGitDiff.split(/^(?=diff --git )/m);
  for (const s of sections) {
    if (!s.startsWith('diff --git ')) continue;
    for (const line of s.split('\n')) {
      if (line.startsWith('@@ ')) break;
      if (line.startsWith('+++ ') && line.slice(4).split('\t')[0] === `b/${path}`) return s;
    }
  }
  return null;
}

const HUNK_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export function buildFrozenInput(args: {
  fileDiff: string;
  path: string;
  startLine: number;
  endLine: number;
  prTitle: string;
  prBody: string;
}):
  | { ok: true; input: { diff: string; files: string[]; pr: { title: string; description: string } }; warnings: string[] }
  | { ok: false; reason: 'fragment_too_large' } {
  const warnings: string[] = [];
  let diff = args.fileDiff;
  if (diff.length > FRAGMENT_MAX_CHARS) {
    const lo = Math.min(args.startLine, args.endLine);
    const hi = Math.max(args.startLine, args.endLine);
    const parts = diff.split(/^(?=@@ )/m);
    const header = parts[0]!.startsWith('@@ ') ? '' : parts.shift()!;
    const kept = parts.filter((h) => {
      const m = HUNK_RE.exec(h);
      if (!m) return false;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      // A hunk with 0 new-side lines touches nothing.
      return count > 0 && Math.max(start, lo) <= Math.min(start + count - 1, hi);
    });
    diff = header + kept.join('');
    if (kept.length === 0 || diff.length > FRAGMENT_MAX_CHARS) {
      return { ok: false, reason: 'fragment_too_large' };
    }
    warnings.push('The file diff was larger than 64 KB; only the hunks touching the finding are kept.');
  }
  if (args.prTitle.length > PR_TITLE_MAX) warnings.push(`The PR title was clipped to ${PR_TITLE_MAX} characters.`);
  if (args.prBody.length > PR_DESCRIPTION_MAX) {
    warnings.push(`The PR description was clipped to ${PR_DESCRIPTION_MAX} characters.`);
  }
  return {
    ok: true,
    input: {
      diff,
      files: [args.path],
      pr: { title: clip(args.prTitle, PR_TITLE_MAX), description: clip(args.prBody, PR_DESCRIPTION_MAX) },
    },
    warnings,
  };
}

/** Lowercase slug of at most 80 chars; `case` when nothing usable is left. */
export function proposeCaseName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, CASE_NAME_MAX)
    .replace(/-+$/, '');
  return slug === '' ? 'case' : slug;
}

export function draftExpectation<F extends FindingLike>(
  finding: F,
  decision: 'accepted' | 'dismissed',
): {
  expectation: {
    type: ExpectationType;
    file: string;
    start_line: number;
    end_line: number;
    severity: F['severity'];
    category: F['category'];
    title: string;
  };
  warnings: string[];
} {
  const warnings: string[] = [];
  if (finding.start_line < 1 || finding.end_line < 1) {
    warnings.push('The finding has no usable line range. Set a range that touches the fragment before saving.');
  }
  return {
    expectation: {
      type: decision === 'accepted' ? 'must_find' : 'must_not_flag',
      file: finding.file,
      start_line: finding.start_line,
      end_line: finding.end_line,
      severity: finding.severity,
      category: finding.category,
      title: clip(finding.title, EXPECTATION_TITLE_MAX),
    },
    warnings,
  };
}
