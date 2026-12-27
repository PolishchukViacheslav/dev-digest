/**
 * One aggregation of an agent's figures (APD-AC18). The Agent Performance row and the Stats tab
 * both build their numbers from `agentFigures`, so for one agent and one window they cannot differ.
 */

import type { CostSummary } from '@devdigest/shared';
import { SMALL_SAMPLE_MIN_DECIDED } from '../constants.js';
import {
  acceptRate,
  averageCost,
  averageLatency,
  taskSet,
  triageCounts,
  type StatsFinding,
  type StatsRun,
} from '../domain.js';
import { costSummary } from './cost.js';

export interface AgentFiguresInput {
  /** The agent's runs in the window. */
  runs: StatsRun[];
  /** The agent's runs in the previous span. */
  prevRuns: StatsRun[];
  findings: StatsFinding[];
  prevFindings: StatsFinding[];
}

export interface AgentFigures {
  runs: number;
  runsLocal: number;
  runsCi: number;
  cost: CostSummary;
  avgCostUsd: number | null;
  avgDurationMs: number | null;
  accepted: number;
  dismissed: number;
  /** Undecided: studio findings nobody acted on plus every CI finding. */
  pending: number;
  decided: number;
  acceptRate: number | null;
  smallSample: boolean;
  acceptRatePrev: number | null;
  decidedPrev: number;
  avgCostPrevUsd: number | null;
  findingsTotal: number;
  lastRunAt: Date | null;
  tasks: Set<string>;
}

/** Fewer decided findings than the threshold: the rate is a small sample. */
export function isSmallSample(decided: number): boolean {
  return decided < SMALL_SAMPLE_MIN_DECIDED;
}

export function agentFigures(input: AgentFiguresInput): AgentFigures {
  const { runs, prevRuns, findings, prevFindings } = input;
  const triage = triageCounts(findings);
  const triagePrev = triageCounts(prevFindings);
  const decided = triage.accepted + triage.dismissed;
  const cost = costSummary(runs);
  let lastRunAt: Date | null = null;
  for (const r of runs) if (lastRunAt === null || r.ranAt > lastRunAt) lastRunAt = r.ranAt;
  return {
    runs: runs.length,
    runsLocal: runs.filter((r) => r.source === 'local').length,
    runsCi: runs.filter((r) => r.source === 'ci').length,
    cost,
    avgCostUsd: cost.avg_usd,
    avgDurationMs: averageLatency(runs.map((r) => r.durationMs)),
    accepted: triage.accepted,
    dismissed: triage.dismissed,
    pending: triage.untriaged,
    decided,
    acceptRate: acceptRate(triage.accepted, triage.dismissed),
    smallSample: isSmallSample(decided),
    acceptRatePrev: acceptRate(triagePrev.accepted, triagePrev.dismissed),
    decidedPrev: triagePrev.accepted + triagePrev.dismissed,
    avgCostPrevUsd: averageCost(prevRuns.map((r) => r.costUsd)),
    findingsTotal: findings.length,
    lastRunAt,
    tasks: taskSet(runs),
  };
}

export interface ActiveCandidate {
  agentId: string;
  name: string;
  runs: number;
}

/** The existing agent with the most runs, ties by name A–Z; null when no agent has a run (APD-AC8). */
export function mostActiveAgent<T extends ActiveCandidate>(rows: T[]): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (r.runs <= 0) continue;
    if (best === null || r.runs > best.runs || (r.runs === best.runs && r.name.localeCompare(best.name) < 0)) best = r;
  }
  return best;
}

export interface Totals {
  accepted: number;
  dismissed: number;
  undecided: number;
  decided: number;
  accept_rate: number | null;
  small_sample: boolean;
}

/** Pooled over all studio findings of the window, deleted agents included (E8). */
export function pooledTotals(findings: StatsFinding[]): Totals {
  const studio = findings.filter((f) => f.source === 'studio');
  const t = triageCounts(studio);
  const decided = t.accepted + t.dismissed;
  return {
    accepted: t.accepted,
    dismissed: t.dismissed,
    undecided: t.untriaged,
    decided,
    accept_rate: acceptRate(t.accepted, t.dismissed),
    small_sample: isSmallSample(decided),
  };
}
