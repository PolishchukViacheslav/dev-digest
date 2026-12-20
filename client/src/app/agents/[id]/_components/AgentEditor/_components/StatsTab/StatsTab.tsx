'use client';

/**
 * StatsTab — per-agent statistics dashboard (Stats tab in Agent Editor).
 * T4: Load stats with useGetAgentStats, render metrics, charts, and history.
 */

interface StatsTabProps {
  agentId: string;
}

export function StatsTab({ agentId }: StatsTabProps) {
  // TODO: T4 implementation
  // - Load stats with useGetAgentStats(agentId)
  // - Render MetricCard for accept rate, cost, duration, findings
  // - Render Sparkline for trend
  // - Render skills and memory lists
  // - Render findings by week bar chart (BarChart)
  // - Render findings by category donut (Donut with formatValue)
  // - Render run history table (AgentRunRow[])
  // - Mount RunTraceSlot for trace opening
  return null;
}
