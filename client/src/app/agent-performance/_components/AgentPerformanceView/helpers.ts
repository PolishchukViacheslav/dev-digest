import type { AgentPerformance, AgentStatsRow } from "@devdigest/shared";
import { SMALL_SAMPLE_MIN_DECIDED } from "@devdigest/shared";
import type { DonutSegment } from "@devdigest/ui";
import { provenanceOfAmounts } from "@/components/CostProvenance/helpers";
import {
  agentColor,
  decidedOf,
  GREY_TILE_COLOR,
  meanOfKnown,
  SLICE_PALETTE_SIZE,
  sliceColor,
} from "@/lib/agentStats";
import {
  DEFAULT_SORT,
  DIR_PARAM,
  MAX_AGENT_SLICES,
  SERVER_UNKNOWN_MODEL_LABEL,
  SORT_DIRS,
  SORT_KEYS,
  SORT_PARAM,
  type SortDir,
  type SortKey,
  type TableSort,
} from "./constants";

const UNNAMED_SLICE_COLOR = "var(--text-muted)";

/** The sort state of a page URL; anything unusable falls back to accept rate descending. */
export function parseSort(search: { get(name: string): string | null }): TableSort {
  const sort = SORT_KEYS.find((k) => k === search.get(SORT_PARAM));
  const dir = SORT_DIRS.find((d) => d === search.get(DIR_PARAM));
  if (!sort) return DEFAULT_SORT;
  return { sort, dir: dir ?? DEFAULT_SORT.dir };
}

/** `base` with the sort written into it; every other parameter (window, tab) is kept. */
export function sortSearchParams(next: TableSort, base: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base);
  params.set(SORT_PARAM, next.sort);
  params.set(DIR_PARAM, next.dir);
  return params;
}

/** 0: at least 5 decided findings, 1: a small sample (1–4), 2: nothing decided (no rate). */
function acceptTier(row: AgentStatsRow): 0 | 1 | 2 {
  const decided = decidedOf(row.accepted, row.dismissed);
  if (decided >= SMALL_SAMPLE_MIN_DECIDED) return 0;
  return decided > 0 ? 1 : 2;
}

/** The figure a column sorts by; null = unknown (sorts after every known value). */
function figureOf(row: AgentStatsRow, key: Exclude<SortKey, "accept">): number | string | null {
  switch (key) {
    case "agent":
      return row.name;
    case "runs":
      return row.runs;
    case "cost":
      return row.avg_cost_usd;
    case "duration":
      return row.avg_duration_ms;
    case "last":
      return row.last_run_at ? Date.parse(row.last_run_at) : null;
  }
}

/** E14 ties: more decided findings first, then more runs, then name A–Z. */
function byTies(a: AgentStatsRow, b: AgentStatsRow): number {
  return (
    decidedOf(b.accepted, b.dismissed) - decidedOf(a.accepted, a.dismissed) ||
    b.runs - a.runs ||
    a.name.localeCompare(b.name)
  );
}

function compareRows(a: AgentStatsRow, b: AgentStatsRow, { sort, dir }: TableSort): number {
  // Agents without runs come last in both directions.
  if ((a.runs === 0) !== (b.runs === 0)) return a.runs === 0 ? 1 : -1;
  if (a.runs === 0) return a.name.localeCompare(b.name);

  const sign = dir === "asc" ? 1 : -1;
  if (sort === "accept") {
    // The tiers keep their order in both directions; the direction only orders the rates inside a tier.
    const tier = acceptTier(a) - acceptTier(b);
    if (tier !== 0) return tier;
    if (a.accept_rate != null && b.accept_rate != null && a.accept_rate !== b.accept_rate) {
      return (a.accept_rate - b.accept_rate) * sign;
    }
    return byTies(a, b);
  }

  const va = figureOf(a, sort);
  const vb = figureOf(b, sort);
  if (va === null || vb === null) {
    if (va !== vb) return va === null ? 1 : -1;
    return byTies(a, b);
  }
  if (va === vb) return byTies(a, b);
  if (typeof va === "string" && typeof vb === "string") return va.localeCompare(vb) * sign;
  return (Number(va) - Number(vb)) * sign;
}

/** The table's rows in the chosen order (the input is not changed). */
export function sortRows(rows: AgentStatsRow[], sort: SortKey, dir: SortDir): AgentStatsRow[] {
  return [...rows].sort((a, b) => compareRows(a, b, { sort, dir }));
}

/** The row expansion's figures over the agent's newest runs (≤ 5, served newest first). */
export function recentSummary(recent: AgentStatsRow["recent"]): {
  count: number;
  avgDurationMs: number | null;
  avgCostUsd: number | null;
  /** Known durations in seconds, oldest first, for the sparkline. */
  durationsSec: number[];
} {
  const oldestFirst = [...recent].reverse();
  return {
    count: recent.length,
    avgDurationMs: meanOfKnown(recent.map((r) => r.duration_ms)),
    avgCostUsd: meanOfKnown(recent.map((r) => r.cost_usd)),
    durationsSec: oldestFirst.flatMap((r) => (r.duration_ms == null ? [] : [r.duration_ms / 1000])),
  };
}

/** Accept-rate change in whole percent points against the previous period, or null when unknown. */
export function acceptTrend(rate: number | null, prev: number | null): number | null {
  return rate == null || prev == null ? null : Math.round(rate * 100) - Math.round(prev * 100);
}

/** The trend arrow needs a real rate in both periods: it is hidden when either is a small sample or
 *  has nothing decided (E13). */
export function showsTrend(row: AgentStatsRow): boolean {
  return (
    row.accept_rate != null &&
    row.accept_rate_prev != null &&
    !row.small_sample &&
    row.decided_prev >= SMALL_SAMPLE_MIN_DECIDED
  );
}

type SliceLabels = {
  /** Text of the slice of deleted agents. */
  deleted: string;
  /** Text of the slice that sums the smallest agents. */
  other: (agents: number) => string;
  /** Legend text of a slice with any estimated cost ("<label> · est."). */
  estimated: (label: string) => string;
};

type AgentCost = AgentPerformance["cost_by_agent"][number];

/**
 * "By agent" slices. At most MAX_AGENT_SLICES agents are shown one by one; with more, the
 * MAX_AGENT_SLICES - 1 largest stay and the rest are summed into one "Other (N agents)" slice (billed
 * and estimated parts summed too), so the slices still add up to TOTAL COST. Every agent slice has its
 * own non-grey colour, its table tile colour when that is free (see `pickSliceColours`); the deleted-agent slice (`agent_id` null) is never grouped and
 * keeps the grey that no other slice uses. Slices without a known cost are absent (APD-AC10, E16).
 */
export function agentCostSegments(
  rows: AgentPerformance["cost_by_agent"],
  labels: SliceLabels,
): DonutSegment[] {
  const costed = rows.filter((c) => c.usd > 0);
  const agents = costed.filter((c) => c.agent_id !== null);
  const deleted = costed.filter((c) => c.agent_id === null);

  let shown = agents;
  let other: AgentCost | null = null;
  if (agents.length > MAX_AGENT_SLICES) {
    const keep = new Set([...agents].sort((a, b) => b.usd - a.usd).slice(0, MAX_AGENT_SLICES - 1));
    shown = agents.filter((c) => keep.has(c));
    const rest = agents.filter((c) => !keep.has(c));
    other = {
      agent_id: null,
      label: labels.other(rest.length),
      usd: sum(rest.map((c) => c.usd)),
      billed_usd: sum(rest.map((c) => c.billed_usd)),
      estimated_usd: sum(rest.map((c) => c.estimated_usd)),
    };
  }

  const slice = (c: AgentCost, name: string, color: string): DonutSegment => ({
    label: provenanceOfAmounts(c) === "estimated" ? labels.estimated(name) : name,
    value: c.usd,
    color,
  });
  const slices = other ? [...shown, other] : shown;
  const colours = pickSliceColours(
    slices.map((c, i) => (other && i === slices.length - 1 ? null : c.agent_id)),
  );
  const coloured = slices.map((c, i) => slice(c, c.label, colours[i] ?? sliceColor(i)));
  return [...coloured, ...deleted.map((c) => slice(c, labels.deleted, UNNAMED_SLICE_COLOR))];
}

/**
 * One colour per slice. An agent's slice takes the colour of its tile in the table (`agentColor`) when
 * that is not the grey `--info` and no earlier slice has it; the others (and "Other", `null`) take the
 * first colour of the slice palette nobody has. Tile colours are claimed first, so a fallback never
 * takes the tile colour of an agent further down.
 */
function pickSliceColours(agentIds: Array<string | null>): string[] {
  const used = new Set<string>();
  const own = agentIds.map((id) => {
    if (id === null) return null;
    const tile = agentColor(id);
    if (tile === GREY_TILE_COLOR || used.has(tile)) return null;
    used.add(tile);
    return tile;
  });
  return own.map((tile) => {
    if (tile !== null) return tile;
    for (let i = 0; i < SLICE_PALETTE_SIZE; i++) {
      const free = sliceColor(i);
      if (!used.has(free)) {
        used.add(free);
        return free;
      }
    }
    return UNNAMED_SLICE_COLOR; // more slices than colours: cannot happen with MAX_AGENT_SLICES
  });
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** "By model" slices; runs without a recorded model show as `unknownLabel`. */
export function modelCostSegments(
  rows: AgentPerformance["cost_by_model"],
  labels: { unknown: string; estimated: (label: string) => string },
): DonutSegment[] {
  return rows
    .filter((c) => c.usd > 0)
    .map((c, i) => {
      const unknown = c.label === SERVER_UNKNOWN_MODEL_LABEL;
      const name = unknown ? labels.unknown : c.label;
      return {
        label: provenanceOfAmounts(c) === "estimated" ? labels.estimated(name) : name,
        value: c.usd,
        color: unknown ? UNNAMED_SLICE_COLOR : sliceColor(i),
      };
    });
}
