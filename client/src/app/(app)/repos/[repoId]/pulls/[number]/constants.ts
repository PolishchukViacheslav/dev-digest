/** Constants for the PR detail page (/repos/:repoId/pulls/:number) and its components. */
import type { Verdict } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** The page's tabs; the active one lives in `?tab=`. */
export const PR_TABS = ["overview", "findings", "diff"] as const;
export type PrTab = (typeof PR_TABS)[number];
export const DEFAULT_PR_TAB: PrTab = "overview";

/** Widest the page content gets (px). */
export const CONTENT_MAX_WIDTH = 1080;

/** Characters of a commit sha shown in short form (git's default abbreviation). */
export const SHORT_SHA_LENGTH = 7;

/** Per-verdict colours, icon and i18n label key (under `prReview.verdict`). Used by the verdict
 *  banner and the review-run header. */
export const VERDICT_META = {
  request_changes: { c: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle", labelKey: "requestChanges" },
  approve: { c: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle", labelKey: "approve" },
  comment: { c: "var(--info)", bg: "var(--info-bg)", icon: "MessageSquare", labelKey: "comment" },
} as const satisfies Record<Verdict, { c: string; bg: string; icon: IconName; labelKey: string }>;
