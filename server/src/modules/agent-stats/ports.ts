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
}

export interface StatsStore {
  /** The agent if it exists in the workspace; null otherwise (other workspaces look absent). */
  findAgent(workspaceId: string, agentId: string): Promise<StatsAgent | null>;

  /** Every agent of the workspace, enabled or not. */
  listAgents(workspaceId: string): Promise<StatsAgent[]>;

  /** Local and CI runs that are not running, ran at or after `since`, newest first. */
  listRuns(workspaceId: string, query: StatsRunQuery): Promise<StatsRun[]>;

  /**
   * Findings produced at or after `since`: studio findings (with their triage)
   * and CI findings (never triaged), attributed to the run's / review's agent.
   */
  listFindings(workspaceId: string, query: StatsRunQuery): Promise<StatsFinding[]>;

  /** The agent's newest runs of any age that are not running, newest first. */
  recentRuns(workspaceId: string, agentId: string, limit: number): Promise<StatsRun[]>;

  /** Latest run time per existing agent (any age). */
  lastRunByAgent(workspaceId: string): Promise<Array<{ agentId: string; ranAt: Date }>>;

  /** Per skill: how many of the agent's runs since `since` recorded it in their trace. */
  skillUsage(workspaceId: string, agentId: string, since: Date): Promise<UsageCount[]>;

  /** Per memory text (≤ 120 chars): how many of the agent's runs since `since` pulled it. */
  memoryUsage(workspaceId: string, agentId: string, since: Date): Promise<UsageCount[]>;
}
