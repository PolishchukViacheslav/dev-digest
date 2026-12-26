import type {
  LearnRequest,
  LearnResponse,
  MemoryPulled,
  MemorySource,
  Severity,
  UnifiedDiff,
} from '@devdigest/shared';

/**
 * Public surface of the memory module (R8). Other modules reach it only through
 * `container.memory` (typed here, built by `wiring.ts` in the composition root).
 */

export interface LearnInput {
  workspaceId: string;
  userId: string;
  /** The PR's repository; the entry is bound to it only for `repo` scope. */
  repoId: string;
  findingId: string;
  request: LearnRequest;
  /** Provenance of the entry: finding, run, multi-run, PR number, repository, agent, the team's decision. */
  source: MemorySource;
}

/** A learned dismissal, as the anchor that suppresses the same finding in a later run (MAR-AC29). */
export interface LearnedDismissal {
  memory_id: string;
  file: string;
  start_line: number;
  end_line: number;
  title: string;
  category: string | null;
  /** Severity of the dismissed finding; null for entries learned before it was recorded. */
  severity: Severity | null;
}

export interface MemoryFacade {
  /** One entry per finding: a second Learn on the same finding returns the existing active entry (`created: false`). */
  learn(input: LearnInput): Promise<LearnResponse>;
  /** The entries to put in the run's prompt (untrusted data); they are marked used now. */
  selectForRun(input: { workspaceId: string; repoId: string; diff: UnifiedDiff }): Promise<MemoryPulled[]>;
  /** Active entries covering the repository that were learned from a dismissed finding. */
  learnedDismissals(input: { workspaceId: string; repoId: string }): Promise<LearnedDismissal[]>;
}
