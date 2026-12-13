import type { PriorPr } from '@devdigest/shared';
import { PRIOR_PRS_LIMIT } from './constants.js';

/** A git commit reduced to what PR-reference parsing needs. */
export interface HistoryCommit {
  sha: string;
  /** Subject line. */
  message: string;
  body?: string;
  author: string;
  date: string;
}

/** The repo the PR belongs to and the PR itself (excluded from its own history). */
export interface HistoryContext {
  /** `<owner>/<name>` of the imported repo. */
  repoFullName: string;
  repoName: string;
  /** Number of the PR whose history is built. */
  selfNumber: number;
}

export interface ParsedPrRef {
  number: number;
  title: string;
  /** GitHub PR page, or null when the repo the PR was opened in is unknown (squash commits). */
  url: string | null;
  /** Identity for grouping: the url, or the merge sha when there is no url. */
  key: string;
}

const MERGE_SUBJECT = /^Merge pull request #(\d+) from ([^/\s]+)\/\S+/;
const SQUASH_SUBJECT = /^(.*\S)\s+\(#(\d+)\)$/;

/**
 * PR reference of a default-branch commit: a GitHub merge commit
 * (`Merge pull request #n from owner/branch`, title = first body line) or a
 * squash commit (`<title> (#n)`). Anything else is not a PR and yields null.
 * The merge URL uses the HEAD owner: it names the repo the PR was opened in,
 * which is right for same-repo branches and for history inherited from upstream.
 * A squash subject carries no repo, and a fork inherits upstream's squash
 * commits (`chore: cleanup before home tasks (#11)` is upstream #11, not the
 * fork's #11), so squash refs get no URL rather than a wrong one.
 */
export function parsePrRef(commit: HistoryCommit, ctx: HistoryContext): ParsedPrRef | null {
  const subject = commit.message.trim();
  const merge = MERGE_SUBJECT.exec(subject);
  if (merge) {
    const number = Number(merge[1]);
    const title =
      (commit.body ?? '')
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.length > 0) ?? subject;
    const url = `https://github.com/${merge[2]}/${ctx.repoName}/pull/${number}`;
    return { number, title, url, key: url };
  }
  const squash = SQUASH_SUBJECT.exec(subject);
  if (squash) {
    const number = Number(squash[2]);
    return { number, title: squash[1]!, url: null, key: `squash:${commit.sha}` };
  }
  return null;
}

function toIso(date: string): string | null {
  const t = Date.parse(date);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/**
 * Prior PRs from per-file commit lists: parse, group by PR url, accumulate the
 * overlapping files (sorted, unique), drop the PR itself, newest first, capped
 * at PRIOR_PRS_LIMIT. Pure: no I/O.
 */
export function buildPriorPrs(
  perFile: ReadonlyArray<{ file: string; commits: readonly HistoryCommit[] }>,
  ctx: HistoryContext,
): PriorPr[] {
  const selfUrl = `https://github.com/${ctx.repoFullName}/pull/${ctx.selfNumber}`;
  const byUrl = new Map<string, PriorPr>();
  for (const { file, commits } of perFile) {
    for (const commit of commits) {
      const ref = parsePrRef(commit, ctx);
      if (!ref || ref.url === selfUrl) continue;
      const mergedAt = toIso(commit.date);
      if (!mergedAt) continue;
      const existing = byUrl.get(ref.key);
      if (!existing) {
        byUrl.set(ref.key, {
          pr_number: ref.number,
          title: ref.title,
          merged_at: mergedAt,
          author: commit.author,
          files_overlap: [file],
          notes: '',
          sha: commit.sha,
          url: ref.url,
        });
      } else if (!existing.files_overlap.includes(file)) {
        existing.files_overlap.push(file);
      }
    }
  }
  return [...byUrl.values()]
    .map((pr) => ({ ...pr, files_overlap: [...pr.files_overlap].sort() }))
    .sort((a, b) => (a.merged_at < b.merged_at ? 1 : a.merged_at > b.merged_at ? -1 : 0))
    .slice(0, PRIOR_PRS_LIMIT);
}
