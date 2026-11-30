/** Constants for the DiffViewer. */
import type { Severity } from "@devdigest/shared";

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** A line's "+" add-comment button (CodeLine marks it `data-add-comment`). A file's buttons are one
 *  roving-focus group: FileCard finds them with this selector, in document order. */
export const ADD_COMMENT_SELECTOR = "button[data-add-comment]";

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Higher = worse. A line with several findings is marked with the worst one. */
export const SEVERITY_RANK = {
  CRITICAL: 3,
  WARNING: 2,
  SUGGESTION: 1,
} as const satisfies Record<Severity, number>;
