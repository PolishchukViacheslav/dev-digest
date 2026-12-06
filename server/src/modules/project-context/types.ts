import type { SpecRead, SpecReadStatus } from '@devdigest/shared';

/**
 * Public surface of the project-context module (R8). Other modules reach it
 * only through `container.projectContext` (typed here, built by `wiring.ts`)
 * or by importing the types from `index.ts`.
 */

/** A document handed to the review prompt; structurally reviewer-core's `SpecDoc`. */
export interface RunDoc {
  path: string;
  content: string;
}

export interface RunContextInput {
  workspaceId: string;
  agentId: string;
  /** Absolute clone path of the PR's repo; `null` while never cloned. */
  clonePath: string | null;
}

export interface RunContext {
  /** Documents to inject, in prompt order, already cut to the token budget. */
  docs: RunDoc[];
  /** One entry per considered path, in prompt order (the trace's `specs_read`). */
  specsRead: SpecRead[];
  /** `project context: N injected, ≈T tokens; skipped: …`, or `null` when nothing was attached. */
  logLine: string | null;
  /** Written only when paths were dropped by the per-run cap. */
  capLogLine: string | null;
}

/** One document read off the clone, with the same verdicts as a review run. */
export interface ProjectDocRead {
  path: string;
  /** Injected text (cut when `truncated`); `null` when nothing is injected. */
  content: string | null;
  status: SpecReadStatus;
  tokens: number;
}

export interface ProjectContextFacade {
  /** Resolves, reads and budgets the documents of one agent for a review run. Never throws on a read error. */
  resolveForRun(input: RunContextInput): Promise<RunContext>;
  /**
   * Document paths of the given agents (agent paths, then enabled-skill paths),
   * ordered and deduped, capped like a run. Unknown agents are skipped.
   */
  resolveDocsForAgents(workspaceId: string, agentIds: string[], repoId: string): Promise<string[]>;
  /** Reads the paths from the repo's clone through the strict reader, applying the run budget. */
  readDocs(workspaceId: string, repoId: string, paths: readonly string[]): Promise<ProjectDocRead[]>;
}
