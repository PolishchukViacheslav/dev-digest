import type { AgentEstimate } from '@devdigest/shared';

/**
 * Per-agent estimates for Configure run (MAR-AC9). Pure: the repository hands in each agent's
 * most recent completed runs, newest first; this module averages them.
 */

/** How many of an agent's latest completed runs the averages use. */
export const ESTIMATE_SAMPLE_RUNS = 10;

/** One completed run of an agent. */
export interface DoneRunSample {
  duration_ms: number | null;
  /** Null = unknown cost; left out of the cost mean, kept in the time mean. */
  cost_usd: number | null;
}

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length;

/** Mean duration and mean known cost over the first 10 samples (newest first), plus how many samples there are. */
export function estimateForAgent(agentId: string, samplesNewestFirst: readonly DoneRunSample[]): AgentEstimate {
  const samples = samplesNewestFirst.slice(0, ESTIMATE_SAMPLE_RUNS);
  if (samples.length === 0) {
    return { agent_id: agentId, avg_duration_ms: null, avg_cost_usd: null, sample_runs: 0 };
  }
  const durations = samples.flatMap((s) => (s.duration_ms == null ? [] : [s.duration_ms]));
  const costs = samples.flatMap((s) => (s.cost_usd == null ? [] : [s.cost_usd]));
  const avgDuration = mean(durations);
  return {
    agent_id: agentId,
    avg_duration_ms: avgDuration == null ? null : Math.round(avgDuration),
    avg_cost_usd: mean(costs),
    sample_runs: samples.length,
  };
}
