/* Inline review findings in the diff (Smart Diff) — the contract between the PR page and
   the shared diff viewer, like DiffCommentApi in comments.ts for GitHub comments. */
import type React from "react";
import type { FindingRecord, Severity } from "@devdigest/shared";

/** Findings shown inline. Rendering and wording are injected so this shared component
 *  doesn't depend on the PR page's FindingCard or its messages. */
export interface DiffFindingsApi {
  byFile: Map<string, FindingRecord[]>;
  /** Show the finding cards. The file dot and the line stripe/label stay either way. */
  show: boolean;
  render: (f: FindingRecord) => React.ReactNode;
  /** Word shown at the right of a cited line ("blocker", "warning", "suggestion"). */
  severityLabel: (severity: Severity) => string;
}

/** The worst finding severity on a line and the word shown for it ("blocker", …). */
export interface LineMarker {
  severity: Severity;
  label: string;
}
