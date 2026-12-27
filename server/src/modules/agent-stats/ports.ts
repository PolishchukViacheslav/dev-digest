/**
 * Agent stats ports — data-access interface the service depends on (R3).
 * The store returns domain records; all aggregation happens in the service/domain.
 */

import type { StatsAgent, StatsFinding, StatsRun, UsageCount } from './domain.js';

export type { StatsAgent, StatsFinding, StatsRun, UsageCount } from './domain.js';

export interface StatsRunQuery {
  /** Only this agent's runs/findings; omit for the whole workspace (deleted agents included). */
  agentId?: string;
  /** Inclusive lower bound on the run / finding time. */
  since: Date;
  /** Exclusive upper bound. */
  until: Date;
}

/** `[since, until)` for the trace-based counts. */
export interface StatsRange {
  since: Date;
  until: Date;
}

export interface StatsStore {
  /** The agent if it exists in the workspace; null otherwise (other workspaces look absent). */
  findAgent(workspaceId: string, agentId: string): Promise<StatsAgent | null>;

  /** Every agent of the workspace, enabled or not. */
  listAgents(workspaceId: string): Promise<StatsAgent[]>;

  /** Local and CI runs that are not running, ran in `[since, until)`, newest first. */
  listRuns(workspaceId: string, query: StatsRunQuery): Promise<StatsRun[]>;

  /**
   * Findings produced in `[since, until)`: studio findings (with their triage)
   * and CI findings (never triaged), attributed to the run's / review's agent.
   */
  listFindings(workspaceId: string, query: StatsRunQuery): Promise<StatsFinding[]>;

  /** Time of the earliest non-running run of the agent (workspace when omitted); null when there is none. */
  earliestRunAt(workspaceId: string, agentId?: string): Promise<Date | null>;

  /** Per skill: how many of the agent's runs in the range recorded it in their trace. */
  skillUsage(workspaceId: string, agentId: string, range: StatsRange): Promise<UsageCount[]>;

  /** Per memory text (≤ 120 chars): how many of the agent's runs in the range pulled it. */
  memoryUsage(workspaceId: string, agentId: string, range: StatsRange): Promise<UsageCount[]>;
}
