"use client";

import type { RunSummary, PrCommit, FindingRecord } from "@devdigest/shared";
import { toEpochMs } from "../../../helpers";
import { CommitRow } from "./CommitRow";
import { RunRow } from "./RunRow";
import { s } from "./styles";

/**
 * PR timeline — every agent run interleaved with the PR's commits, newest-first
 * and DB-backed so it survives reload. Showing commits between runs makes it
 * clear which commit each review ran against. Failed runs show their error
 * inline; the logs icon opens a run's trace. The badge shows the run's outcome
 * (see outcomeOf). The two kinds of row are CommitRow and RunRow.
 */

type TimelineItem =
  | { kind: "run"; ts: number; run: RunSummary }
  | { kind: "commit"; ts: number; commit: PrCommit };

const NO_FINDINGS: FindingRecord[] = [];

export function RunHistory({
  runs,
  commits = [],
  onOpenTrace,
  onGoToReview,
  onDelete,
  findingsByRun,
}: {
  runs: RunSummary[];
  commits?: PrCommit[];
  /** Findings per run_id (from the already-loaded reviews). When a settled run has
   *  findings here, the row shows severity icons + a findings popover instead of
   *  the plain "N finding(s)" text. */
  findingsByRun?: Record<string, FindingRecord[]>;
  /** Open the trace + log drawer for a run (the logs icon). */
  onOpenTrace: (runId: string) => void;
  /** Jump to this run's inline review accordion below (clicking the agent name). */
  onGoToReview?: (runId: string) => void;
  onDelete?: (runId: string) => void;
}) {
  if (runs.length === 0 && commits.length === 0) return null;

  const items: TimelineItem[] = [
    ...runs.map((run) => ({ kind: "run" as const, ts: toEpochMs(run.ran_at), run })),
    ...commits.map((commit) => ({ kind: "commit" as const, ts: toEpochMs(commit.committed_at), commit })),
  ].sort((a, b) => b.ts - a.ts);

  return (
    <div style={s.list}>
      {items.map((item) =>
        item.kind === "commit" ? (
          <CommitRow key={`commit:${item.commit.sha}`} commit={item.commit} />
        ) : (
          <RunRow
            key={`run:${item.run.run_id}`}
            run={item.run}
            findings={findingsByRun?.[item.run.run_id] ?? NO_FINDINGS}
            onOpenTrace={onOpenTrace}
            onGoToReview={onGoToReview}
            onDelete={onDelete}
          />
        ),
      )}
    </div>
  );
}
