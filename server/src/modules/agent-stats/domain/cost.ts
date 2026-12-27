/**
 * Cost with provenance — pure (APD-AC9, AC10, AC21, AC22).
 *
 * Every figure is computed over one set of counted runs. `total = billed + estimated`, so the
 * invariant is exact. Runs of unknown cost are counted in `runs_without_cost`, never as $0.
 */

import type { CostSummary, RunCostSource } from '@devdigest/shared';
import { DELETED_AGENT_LABEL, UNKNOWN_MODEL_LABEL } from '../constants.js';
import type { StatsAgent, StatsRun } from '../domain.js';

type CostRun = Pick<StatsRun, 'costUsd' | 'costSource'>;

/** `provider` / `estimate` as stored, `unrecorded` for a known cost with no source, null for an unknown cost. */
export function runCostSource(run: CostRun): RunCostSource | null {
  if (run.costUsd === null) return null;
  return run.costSource ?? 'unrecorded';
}

export function costSummary(runs: CostRun[]): CostSummary {
  let billed = 0;
  let estimated = 0;
  let runsBilled = 0;
  let runsEstimated = 0;
  let runsUnrecorded = 0;
  let withoutCost = 0;
  for (const r of runs) {
    const source = runCostSource(r);
    if (source === null || r.costUsd === null) {
      withoutCost++;
    } else if (source === 'provider') {
      billed += r.costUsd;
      runsBilled++;
    } else {
      estimated += r.costUsd;
      runsEstimated++;
      if (source === 'unrecorded') runsUnrecorded++;
    }
  }
  const withCost = runsBilled + runsEstimated;
  const total = withCost === 0 ? null : billed + estimated;
  return {
    total_usd: total,
    avg_usd: total === null ? null : total / withCost,
    billed_usd: billed,
    estimated_usd: estimated,
    runs_with_cost: withCost,
    runs_billed: runsBilled,
    runs_estimated: runsEstimated,
    runs_source_unrecorded: runsUnrecorded,
    runs_without_cost: withoutCost,
    basis: withCost === 0 ? 'none' : runsEstimated === 0 ? 'billed' : runsBilled === 0 ? 'estimated' : 'mixed',
  };
}

interface Slice {
  usd: number;
  billed_usd: number;
  estimated_usd: number;
}

function addTo(slice: Slice, run: CostRun & { costUsd: number }): void {
  if (run.costSource === 'provider') slice.billed_usd += run.costUsd;
  else slice.estimated_usd += run.costUsd;
  slice.usd = slice.billed_usd + slice.estimated_usd;
}

const byUsdThenLabel = (a: { usd: number; label: string }, b: { usd: number; label: string }) =>
  b.usd - a.usd || a.label.localeCompare(b.label);

/**
 * One slice per agent id (agents sharing a name stay apart), labelled by the current name, and one
 * `agent_id: null` slice for runs whose agent is gone. Runs of unknown cost are skipped.
 */
export function costByAgent(
  runs: Pick<StatsRun, 'agentId' | 'costUsd' | 'costSource'>[],
  agents: Pick<StatsAgent, 'id' | 'name'>[],
): Array<{ agent_id: string | null; label: string; usd: number; billed_usd: number; estimated_usd: number }> {
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const slices = new Map<string | null, Slice>();
  for (const r of runs) {
    if (r.costUsd === null) continue;
    const key = r.agentId !== null && names.has(r.agentId) ? r.agentId : null;
    const slice = slices.get(key) ?? { usd: 0, billed_usd: 0, estimated_usd: 0 };
    addTo(slice, { ...r, costUsd: r.costUsd });
    slices.set(key, slice);
  }
  return Array.from(slices, ([agent_id, s]) => ({
    agent_id,
    label: agent_id === null ? DELETED_AGENT_LABEL : (names.get(agent_id) as string),
    ...s,
  })).sort((a, b) => byUsdThenLabel(a, b) || String(a.agent_id).localeCompare(String(b.agent_id)));
}

/** One slice per model; runs without a recorded model go to "Unknown model". */
export function costByModel(
  runs: Pick<StatsRun, 'model' | 'costUsd' | 'costSource'>[],
): Array<{ label: string; usd: number; billed_usd: number; estimated_usd: number }> {
  const slices = new Map<string, Slice>();
  for (const r of runs) {
    if (r.costUsd === null) continue;
    const label = r.model && r.model.trim() !== '' ? r.model : UNKNOWN_MODEL_LABEL;
    const slice = slices.get(label) ?? { usd: 0, billed_usd: 0, estimated_usd: 0 };
    addTo(slice, { ...r, costUsd: r.costUsd });
    slices.set(label, slice);
  }
  return Array.from(slices, ([label, s]) => ({ label, ...s })).sort(byUsdThenLabel);
}
