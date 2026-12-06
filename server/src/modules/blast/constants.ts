/** Prior PRs returned by `GET /pulls/:id/history`. */
export const PRIOR_PRS_LIMIT = 5;
/** Changed files whose history is read (one `git log` per file). */
export const HISTORY_MAX_FILES = 30;
/** Commits read per file from the first-parent history. */
export const HISTORY_COMMITS_PER_FILE = 20;
