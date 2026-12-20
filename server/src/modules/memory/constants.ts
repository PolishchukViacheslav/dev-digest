/** Memory module constants. Fixed and documented; none is configurable (DEC14, DEC16). */

/** Most entries one run pulls into its prompt (DEC16). */
export const MAX_PULLED_ENTRIES = 8;

/** Most estimated tokens of memory content one run pulls into its prompt (DEC16). */
export const MAX_PULLED_TOKENS = 1500;

/** An entry unused (or never used and created) for longer than this many days is stale. */
export const STALE_DAYS = 60;

/** An entry that is not anchored to a changed file is relevant when it shares at least this many terms with the diff. */
export const MIN_SHARED_TERMS = 2;

/** Two entries with the same decision are duplicates when their content word sets share at least this Jaccard index. */
export const DUPLICATE_CONTENT_JACCARD = 0.6;

/** With an embedder, at most this many keyword matches are re-ranked by one batch embedding call. */
export const SEARCH_RANK_LIMIT = 50;

/** Longest memory content in characters (same bound as the LearnRequest contract). */
export const CONTENT_MAX = 2000;

/** Terms shorter than this are ignored when comparing entries with a diff. */
export const MIN_TERM_LENGTH = 3;

/**
 * An alphanumeric run longer than this (a hash, a base64 blob, minified code) is dropped whole
 * before camelCase splitting: it carries no meaning and is attacker-sized diff text.
 */
export const MAX_TERM_TOKEN_LENGTH = 64;

/** Only this much of the raw diff is scanned for terms. */
export const MAX_DIFF_SCAN_CHARS = 500_000;

/** Prefix of the reason of every event written by the curator; `last_curated_at` is the newest such event. */
export const CURATOR_REASON_PREFIX = 'curator: ';

export const CURATOR_REASON = {
  merged: `${CURATOR_REASON_PREFIX}merged duplicates`,
  stale: `${CURATOR_REASON_PREFIX}unused for over ${STALE_DAYS} days`,
  conflict: `${CURATOR_REASON_PREFIX}conflicting decision`,
} as const;

/** Reason recorded when the user deletes (archives) an entry. */
export const DELETE_REASON = 'deleted by user';

/** Reason recorded when the user restores an entry. */
export const RESTORE_REASON = 'restored by user';
