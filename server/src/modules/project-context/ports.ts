import type { ProjectDocStatus } from '@devdigest/shared';

/** Outcome of reading one repo-relative path off a clone. */
export type CloneReadStatus = 'ok' | 'missing' | 'too_large' | 'unreadable';

export interface CloneReadResult {
  status: CloneReadStatus;
  /** Decoded text, only when `status` is `ok`. */
  content: string | null;
}

export interface CloneDocListing {
  /** False when the clone root does not exist (never cloned). */
  cloned: boolean;
  /** Every matching file, including the ones beyond `limit`. */
  total: number;
  /** The first `limit` matches in path order. */
  docs: { path: string; status: ProjectDocStatus; content: string | null }[];
}

export interface CloneDocListOptions {
  /** Decides, from a `/`-separated repo-relative path, whether a file is a document. */
  match: (rel: string) => boolean;
  /** Directory names pruned anywhere in the tree. */
  excludeDirs: readonly string[];
  limit: number;
}

/**
 * Strict reader of documents inside a cloned repository. A clone is untrusted:
 * a path is readable only when no symlink lies on it, it is a regular file of
 * at most 2 MB and its bytes are valid UTF-8.
 */
export interface CloneDocReader {
  list(cloneRoot: string, opts: CloneDocListOptions): Promise<CloneDocListing>;
  read(cloneRoot: string, rel: string): Promise<CloneReadResult>;
  /** Same verdict as `read` without handing the text back (attach-time validation). */
  check(cloneRoot: string, rel: string): Promise<CloneReadStatus>;
}
