import { describe, expect, it } from "vitest";
import type { AgentStatsRow, CostSummary } from "@devdigest/shared";
import { agentColor } from "@/lib/agentStats";
import {
  acceptTrend,
  agentCostSegments,
  modelCostSegments,
  parseSort,
  recentSummary,
  showsTrend,
  sortRows,
  sortSearchParams,
} from "./helpers";

const COST: CostSummary = {
  total_usd: null,
  avg_usd: null,
  billed_usd: 0,
  estimated_usd: 0,
  runs_with_cost: 0,
  runs_billed: 0,
  runs_estimated: 0,
  runs_source_unrecorded: 0,
  runs_without_cost: 0,
  basis: "none",
};

const row = (name: string, over: Partial<AgentStatsRow> = {}): AgentStatsRow => ({
  agent_id: `id-${name}`,
  name,
  enabled: true,
  runs: 10,
  runs_local: 10,
  runs_ci: 0,
  avg_cost_usd: 0.05,
  avg_duration_ms: 5000,
  cost: COST,
  accepted: 0,
  dismissed: 0,
  pending: 0,
  accept_rate: null,
  accept_rate_prev: null,
  decided_prev: 0,
  small_sample: true,
  cost_usd_prev: null,
  task_count: 0,
  last_run_at: "2026-12-20T09:00:00Z",
  recent: [],
  ...over,
});

/** accepted + dismissed = decided, rate derived. */
const decided = (name: string, accepted: number, dismissed: number, over: Partial<AgentStatsRow> = {}) =>
  row(name, {
    accepted,
    dismissed,
    accept_rate: accepted / (accepted + dismissed),
    small_sample: accepted + dismissed < 5,
    ...over,
  });

const names = (rows: AgentStatsRow[]) => rows.map((r) => r.name);

describe("sortRows", () => {
  it("accept-rate sort: ≥ 5 decided, then small sample, then none decided, then no runs, in both directions, ties by decided, runs, name", () => {
    const rows = [
      row("None-B"),
      decided("Small-90", 9, 1, { runs: 10 }), // 10 decided → big sample, 90 %
      decided("Tiny-100", 4, 0), // small sample, 100 %
      row("NoRuns", { runs: 0, last_run_at: null, avg_cost_usd: null, avg_duration_ms: null }),
      decided("Big-50-few", 5, 5, { runs: 3 }),
      decided("Big-50-many", 10, 10, { runs: 3 }), // same 50 %, more decided
      decided("Big-50-runs", 5, 5, { runs: 9 }), // same rate and decided, more runs
      decided("Tiny-25", 1, 3),
      row("None-A"),
    ];

    // desc: the tiers stay in order, the rate descends inside a tier
    expect(names(sortRows(rows, "accept", "desc"))).toEqual([
      "Small-90",
      "Big-50-many",
      "Big-50-runs",
      "Big-50-few",
      "Tiny-100",
      "Tiny-25",
      "None-A",
      "None-B",
      "NoRuns",
    ]);
    // asc: the tiers do NOT flip; only the rates inside a tier reverse (ties keep the same rule)
    expect(names(sortRows(rows, "accept", "asc"))).toEqual([
      "Big-50-many",
      "Big-50-runs",
      "Big-50-few",
      "Small-90",
      "Tiny-25",
      "Tiny-100",
      "None-A",
      "None-B",
      "NoRuns",
    ]);
  });

  it("every column sorts unknown after known and no-run agents last", () => {
    const rows = [
      row("B", { runs: 4, avg_cost_usd: null, avg_duration_ms: 9000, last_run_at: "2026-12-01T00:00:00Z" }),
      row("A", { runs: 9, avg_cost_usd: 0.2, avg_duration_ms: null, last_run_at: null }),
      row("C", { runs: 6, avg_cost_usd: 0.1, avg_duration_ms: 3000, last_run_at: "2026-12-10T00:00:00Z" }),
      row("Idle", { runs: 0, avg_cost_usd: null, avg_duration_ms: null, last_run_at: null }),
    ];
    const order = (key: Parameters<typeof sortRows>[1], dir: "asc" | "desc") =>
      names(sortRows(rows, key, dir));

    expect(order("agent", "asc")).toEqual(["A", "B", "C", "Idle"]);
    expect(order("agent", "desc")).toEqual(["C", "B", "A", "Idle"]);
    expect(order("runs", "desc")).toEqual(["A", "C", "B", "Idle"]);
    expect(order("runs", "asc")).toEqual(["B", "C", "A", "Idle"]);
    // unknown average cost (B) after the known ones, in both directions
    expect(order("cost", "asc")).toEqual(["C", "A", "B", "Idle"]);
    expect(order("cost", "desc")).toEqual(["A", "C", "B", "Idle"]);
    // unknown duration (A) last
    expect(order("duration", "asc")).toEqual(["C", "B", "A", "Idle"]);
    expect(order("duration", "desc")).toEqual(["B", "C", "A", "Idle"]);
    // newest run first on desc; A has no last run
    expect(order("last", "desc")).toEqual(["C", "B", "A", "Idle"]);
    expect(order("last", "asc")).toEqual(["B", "C", "A", "Idle"]);
    // the input order is untouched
    expect(names(rows)).toEqual(["B", "A", "C", "Idle"]);
  });
});

describe("sort URL state", () => {
  it("reads sort and dir, falls back to accept rate descending, and keeps the window when writing", () => {
    expect(parseSort(new URLSearchParams(""))).toEqual({ sort: "accept", dir: "desc" });
    expect(parseSort(new URLSearchParams("sort=cost&dir=asc"))).toEqual({ sort: "cost", dir: "asc" });
    expect(parseSort(new URLSearchParams("sort=bogus&dir=asc"))).toEqual({ sort: "accept", dir: "desc" });
    expect(parseSort(new URLSearchParams("sort=runs&dir=sideways"))).toEqual({ sort: "runs", dir: "desc" });

    const next = sortSearchParams(
      { sort: "agent", dir: "asc" },
      new URLSearchParams("from=2026-12-01&to=2026-12-10"),
    );
    expect(next.toString()).toBe("from=2026-12-01&to=2026-12-10&sort=agent&dir=asc");
  });
});

describe("cost slices", () => {
  it("one slice per agent id (same names stay apart), a Deleted agent slice, est. only with estimated cost, Unknown model", () => {
    const slices = agentCostSegments(
      [
        { agent_id: "a-1", label: "Reviewer", usd: 3, billed_usd: 3, estimated_usd: 0 },
        { agent_id: "a-2", label: "Reviewer", usd: 2, billed_usd: 1, estimated_usd: 1 },
        { agent_id: null, label: "Deleted agent", usd: 0.5, billed_usd: 0.5, estimated_usd: 0 },
        { agent_id: "a-3", label: "Free", usd: 0, billed_usd: 0, estimated_usd: 0 },
      ],
      { deleted: "Removed agent", other: (n) => `Other (${n})`, estimated: (l) => `${l} (est)` },
    );
    expect(slices.map((s) => s.label)).toEqual(["Reviewer", "Reviewer (est)", "Removed agent"]);
    expect(slices.map((s) => s.value)).toEqual([3, 2, 0.5]);
    expect(new Set(slices.map((s) => s.color)).size).toBe(3);

    const models = modelCostSegments(
      [
        { label: "gpt-4.1", usd: 6.1, billed_usd: 6.1, estimated_usd: 0 },
        { label: "Unknown model", usd: 0.2, billed_usd: 0, estimated_usd: 0.2 },
      ],
      { unknown: "No model recorded", estimated: (l) => `${l} (est)` },
    );
    expect(models.map((s) => s.label)).toEqual(["gpt-4.1", "No model recorded (est)"]);
  });
});

describe("By agent slices with many agents", () => {
  const agent = (n: number, usd: number, estimated = 0) => ({
    agent_id: `a-${n}`,
    label: `Agent ${n}`,
    usd,
    billed_usd: usd - estimated,
    estimated_usd: estimated,
  });
  const labels = {
    deleted: "Deleted agent",
    other: (n: number) => `Other (${n})`,
    estimated: (l: string) => `${l} · est.`,
  };
  const GREY = "var(--text-muted)";
  const GREYS = [GREY, "var(--info)"];
  const deleted = { agent_id: null, label: "x", usd: 0.5, billed_usd: 0.5, estimated_usd: 0 };

  it("gives 7 agents 7 distinct colours, none of them grey; the deleted slice is the only grey one", () => {
    const rows = [...Array.from({ length: 7 }, (_, i) => agent(i, 10 - i)), deleted];
    const slices = agentCostSegments(rows, labels);
    // 7 agents fit without grouping, then the deleted-agent slice
    expect(slices).toHaveLength(8);
    const agentColors = slices.slice(0, 7).map((s) => s.color);
    expect(new Set(agentColors).size).toBe(7);
    // neither the muted grey of unnamed slices nor the grey --info tile colour is used by an agent
    for (const grey of GREYS) expect(agentColors).not.toContain(grey);
    expect(slices[7]).toMatchObject({ label: "Deleted agent", color: GREY });
  });

  it("with 8 agents groups the 2 smallest into Other, so every slice keeps its own colour", () => {
    const rows = Array.from({ length: 8 }, (_, i) => agent(i, 8 - i));
    const slices = agentCostSegments(rows, labels);
    // 6 largest + Other (agents 6 and 7: 2 + 1 USD)
    expect(slices).toHaveLength(7);
    expect(slices[6]).toMatchObject({ label: "Other (2)", value: 3 });
    expect(new Set(slices.map((s) => s.color)).size).toBe(7);
  });

  it("with 20 agents shows the 6 largest and Other (14) with the exact sums; the deleted slice stays apart; the total is kept", () => {
    // Agent 0..19 cost 20..1 USD; agent 15 (cost 5) is partly estimated and falls into Other
    const rows = [...Array.from({ length: 20 }, (_, i) => agent(i, 20 - i, i === 15 ? 2 : 0)), deleted];
    const slices = agentCostSegments(rows, labels);

    expect(slices.map((s) => s.label)).toEqual([
      "Agent 0",
      "Agent 1",
      "Agent 2",
      "Agent 3",
      "Agent 4",
      "Agent 5",
      "Other (14) · est.",
      "Deleted agent",
    ]);
    // Agents 6..19 cost 14+13+...+1 = 105
    expect(slices[6]?.value).toBe(105);
    expect(slices[7]?.value).toBe(0.5);
    expect(slices.reduce((a, s) => a + s.value, 0)).toBeCloseTo(
      rows.reduce((a, r) => a + r.usd, 0),
      10,
    );
    // every slice has its own colour, and only the deleted-agent slice is grey
    expect(new Set(slices.map((s) => s.color)).size).toBe(8);
    for (const grey of GREYS) expect(slices.slice(0, 7).map((s) => s.color)).not.toContain(grey);
  });

  it("gives a slice its agent's tile colour when that colour is free, else the first unused slice colour", () => {
    // tile colours (hash of the id): a-3 red, a-1 teal, a-2 green; a-0 and a-8 both amber; a-6 grey (--info)
    const free = agentCostSegments([agent(3, 5), agent(1, 4), agent(2, 3)], labels);
    expect(free.map((x) => x.color)).toEqual([agentColor("a-3"), agentColor("a-1"), agentColor("a-2")]);
    expect(free.map((x) => x.color)).toEqual(["var(--crit)", "#14b8a6", "var(--ok)"]);

    // a-8 finds amber taken by a-0 and a-6 has a grey tile: both take the first colours nobody has
    const clash = agentCostSegments([agent(0, 5), agent(8, 4), agent(6, 3)], labels);
    expect(clash.map((x) => x.color)).toEqual(["var(--warn)", "var(--crit)", "var(--accent)"]);
  });

  it("gives Other the first unused non-grey colour, after every agent slice has claimed its tile colour", () => {
    // 8 agents (a-0..a-7): the 6 largest are a-0..a-5, Other sums a-6 and a-7
    const rows = Array.from({ length: 8 }, (_, i) => agent(i, 8 - i));
    const slices = agentCostSegments(rows, labels);
    const colours = slices.map((x) => x.color);
    // a-0 amber, a-1 teal, a-2 green, a-3 red, a-4 pink, a-5 blue accent: all free, all kept
    expect(colours.slice(0, 6)).toEqual(
      ["a-0", "a-1", "a-2", "a-3", "a-4", "a-5"].map((id) => agentColor(id)),
    );
    // the only colour of the slice palette left is purple
    expect(colours[6]).toBe("#8b5cf6");
    expect(slices.reduce((sum, x) => sum + x.value, 0)).toBe(36);
  });

  it("shows no est. marker on Other when none of its agents has estimated cost", () => {
    const rows = Array.from({ length: 9 }, (_, i) => agent(i, 9 - i));
    const slices = agentCostSegments(rows, labels);
    // 6 largest + Other (agents 6..8: 3 + 2 + 1 USD), all billed
    expect(slices).toHaveLength(7);
    expect(slices[6]).toMatchObject({ label: "Other (3)", value: 6 });
  });

  it("never gives a named model the grey of the Unknown model slice", () => {
    const models = modelCostSegments(
      [
        ...Array.from({ length: 8 }, (_, i) => ({
          label: `model-${i}`,
          usd: 8 - i,
          billed_usd: 8 - i,
          estimated_usd: 0,
        })),
        { label: "Unknown model", usd: 0.2, billed_usd: 0.2, estimated_usd: 0 },
      ],
      { unknown: "Unknown model", estimated: (l) => `${l} · est.` },
    );
    // 8 named models use non-grey colours; only the unknown-model slice is grey
    for (const grey of GREYS) expect(models.slice(0, 8).map((s) => s.color)).not.toContain(grey);
    expect(models[8]?.color).toBe(GREY);
  });
});

describe("row figures", () => {
  it("averages the last runs over known values only", () => {
    const summary = recentSummary([
      { ran_at: "2026-12-20T10:00:00Z", duration_ms: 7200, cost_usd: null, cost_source: null },
      { ran_at: "2026-12-19T10:00:00Z", duration_ms: 7000, cost_usd: 0.05, cost_source: "provider" },
    ]);
    expect(summary).toEqual({ count: 2, avgDurationMs: 7100, avgCostUsd: 0.05, durationsSec: [7, 7.2] });
    expect(acceptTrend(0.78, 0.7)).toBe(8);
    expect(acceptTrend(null, 0.7)).toBeNull();
  });

  it("shows the trend arrow only when both periods have at least 5 decided findings", () => {
    const base = decided("T", 8, 2, { accept_rate_prev: 0.5, decided_prev: 6 });
    expect(showsTrend(base)).toBe(true);
    expect(showsTrend({ ...base, decided_prev: 4 })).toBe(false);
    expect(showsTrend({ ...base, small_sample: true })).toBe(false);
    expect(showsTrend({ ...base, accept_rate_prev: null })).toBe(false);
    expect(showsTrend({ ...base, accept_rate: null })).toBe(false);
  });
});
