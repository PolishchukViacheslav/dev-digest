import type { AgentPerformance, AgentStatsRow } from "@devdigest/shared";
import type { DonutSegment } from "@devdigest/ui";
import { agentColor, meanOfKnown, PALETTE_SIZE, paletteColor } from "@/lib/agentStats";
import { SERVER_DELETED_AGENT_LABEL, SERVER_UNKNOWN_MODEL_LABEL } from "./constants";

const UNNAMED_SLICE_COLOR = "var(--text-muted)";

/** Pooled triage over every agent row: the AVG ACCEPT RATE card's numerator and denominator. */
export function pooledTriage(rows: AgentStatsRow[]): {
  accepted: number;
  dismissed: number;
  untriaged: number;
} {
  return rows.reduce(
    (acc, r) => ({
      accepted: acc.accepted + r.accepted,
      dismissed: acc.dismissed + r.dismissed,
      untriaged: acc.untriaged + r.pending,
    }),
    { accepted: 0, dismissed: 0, untriaged: 0 },
  );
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

/**
 * "By agent" slices in each agent's own colour; the server's deleted-agent slice gets the
 * translated `deletedLabel` and a neutral colour (CI-AC32). Slices without a known cost are absent.
 */
export function agentCostSegments(
  data: Pick<AgentPerformance, "cost_by_agent" | "agents">,
  deletedLabel: string,
): DonutSegment[] {
  const idByName = new Map(data.agents.map((a) => [a.name, a.agent_id]));
  const used = new Set<string>();
  // Two agents can hash to the same tile colour; in one donut every slice must stay distinguishable.
  const distinct = (preferred: string) => {
    let color = preferred;
    for (let i = 0; used.has(color) && i < PALETTE_SIZE; i++) color = paletteColor(i);
    used.add(color);
    return color;
  };
  return data.cost_by_agent
    .filter((c) => c.usd > 0)
    .map((c, i) => {
      if (c.label === SERVER_DELETED_AGENT_LABEL && !idByName.has(c.label)) {
        return { label: deletedLabel, value: c.usd, color: UNNAMED_SLICE_COLOR };
      }
      const id = idByName.get(c.label);
      return { label: c.label, value: c.usd, color: distinct(id ? agentColor(id) : paletteColor(i)) };
    });
}

/** "By model" slices; runs without a recorded model show as `unknownLabel`. */
export function modelCostSegments(
  rows: AgentPerformance["cost_by_model"],
  unknownLabel: string,
): DonutSegment[] {
  return rows
    .filter((c) => c.usd > 0)
    .map((c, i) =>
      c.label === SERVER_UNKNOWN_MODEL_LABEL
        ? { label: unknownLabel, value: c.usd, color: UNNAMED_SLICE_COLOR }
        : { label: c.label, value: c.usd, color: paletteColor(i) },
    );
}
