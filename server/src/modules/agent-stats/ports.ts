/**
 * Agent stats ports — data-access interfaces.
 */

import type { StatPoint } from '@devdigest/shared';

export interface StatsRow {
  agentId: string | null;
  agentName: string;
  agentEnabled: boolean;
  source: 'local' | 'ci';
  repo: string | null;
  prNumber: number | null;
  status: string;
  costUsd: number | null;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  findingsCount: number | null;
  acceptedCount: number;
  dismissedCount: number;
  pendingCount: number;
  ranAt: Date;
  severity: string;
  category: string;
  skillName: string | null;
  memoryText: string | null;
}

export interface AgentTaskSet {
  agentId: string;
  tasks: Set<string>; // "repo:pr" pairs
}

export interface StatsStore {
  /**
   * Get stats for a single agent in a workspace within a time window.
   * Returns aggregated metrics: runs, findings, costs, trends, top skills/memory.
   * Throws when the agent doesn't exist or is not in the workspace.
   */
  getAgentStats(
    workspaceId: string,
    agentId: string,
    days: number,
  ): Promise<{
    agentId: string;
    agentName: string;
    agentEnabled: boolean;
    runs: StatsRow[];
    findings: Array<{
      agentId: string | null;
      severity: string;
      category: string;
      acceptedAt: Date | null;
      dismissedAt: Date | null;
    }>;
    skills: Array<{ name: string; count: number }>;
    memory: Array<{ text: string; count: number }>;
    runHistory: Array<{
      runId: string;
      ranAt: Date;
      source: 'local' | 'ci';
      repo: string | null;
      prNumber: number | null;
      costUsd: number | null;
      durationMs: number | null;
      tokensIn: number | null;
      tokensOut: number | null;
      findingsCount: number | null;
      status: string;
    }>;
  }>;

  /**
   * Get performance data for all agents in a workspace within a time window.
   * Returns one row per agent with aggregated metrics.
   */
  getAgentPerformance(
    workspaceId: string,
    days: number,
  ): Promise<{
    rows: Array<{
      agentId: string;
      agentName: string;
      agentEnabled: boolean;
      runs: number;
      runsLocal: number;
      runsCi: number;
      costUsd: number | null;
      durationMs: number | null;
      acceptedCount: number;
      dismissedCount: number;
      pendingCount: number;
      tasks: Set<string>; // "repo:pr" pairs
      criticalCount: number;
      warningCount: number;
      suggestionCount: number;
    }>;
    prevRows: Array<{
      agentId: string;
      costUsd: number | null;
      acceptedCount: number;
      dismissedCount: number;
    }>;
    costByAgent: Array<{ agentId: string; name: string; costUsd: number }>;
    costByModel: Array<{ model: string; costUsd: number }>;
    costUnknownRuns: number;
    runsByDay: Array<{ label: string; value: number }>;
  }>;
}
