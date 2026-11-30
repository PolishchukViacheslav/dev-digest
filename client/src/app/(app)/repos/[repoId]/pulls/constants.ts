/** Constants for the PR list (/repos/:repoId/pulls). The PR detail route (pulls/[number]) shares the
 *  status and finding-severity ones through this parent route. */
import { type PrStatus, Severity } from "@devdigest/shared";

/**
 * Review status → colour token + i18n label key (under `list.status`). Open PRs
 * carry a derived review status (needs_review / reviewed / stale); merged/closed
 * keep their GitHub merge state.
 */
export const STATUS_META = {
  needs_review: { c: "var(--warn)", labelKey: "needs_review" },
  reviewed: { c: "var(--ok)", labelKey: "reviewed" },
  stale: { c: "var(--stale)", labelKey: "stale" },
  open: { c: "var(--warn)", labelKey: "open" },
  merged: { c: "var(--ok)", labelKey: "merged" },
  closed: { c: "var(--stale)", labelKey: "closed" },
} as const satisfies Record<PrStatus, { c: string; labelKey: PrStatus }>;

/** Open PRs carry a derived review status; everything else is merged/closed. */
export const OPEN_STATUSES = ["needs_review", "reviewed", "stale"] as const satisfies readonly PrStatus[];

/** Status filter applied when the URL has none: the most actionable one. */
export const DEFAULT_STATUS_FILTER = "needs_review" satisfies PrStatus;

/** PR-list sort orders (by last update), in the order the sort select lists them; the active one lives
 *  in `?sort=`. Each is also the i18n label key under `list.sort`. */
export const PULL_SORTS = ["newest", "oldest"] as const;
export type PullSort = (typeof PULL_SORTS)[number];

/** Sort order when the URL has none (it is left out of the URL). */
export const DEFAULT_PULL_SORT: PullSort = "newest";

/** Grid template for both the header row and PR rows (one track per COLUMN_KEYS entry). */
export const GRID = "1fr 132px 92px 60px 112px 118px 70px 78px";

/** Column header i18n keys (under `list.columns`), in display order. */
export const COLUMN_KEYS = [
  "pullRequest",
  "author",
  "size",
  "score",
  "findings",
  "status",
  "cost",
  "updated",
] as const;

/** Number of skeleton rows shown while loading. */
export const SKELETON_ROWS = 4;

/** Finding severity levels in display order (the contract's order: CRITICAL → SUGGESTION). */
export const SEVERITY_LEVELS = Severity.options;

/** Sort weight per severity (lower = shown first). */
export const SEVERITY_ORDER = {
  CRITICAL: 0,
  WARNING: 1,
  SUGGESTION: 2,
} as const satisfies Record<Severity, number>;

/** Confidence below this is hidden when "hide low confidence" is on. */
export const LOW_CONFIDENCE_THRESHOLD = 0.65;
