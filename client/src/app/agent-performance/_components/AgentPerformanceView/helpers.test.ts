import { describe, expect, it } from "vitest";
import type { AgentStatsRow } from "@devdigest/shared";
import { agentCostSegments, modelCostSegments, pooledTriage, recentSummary } from "./helpers";

const agentRow = (agent_id: string, name: string, over: Partial<AgentStatsRow> = {}) =>
  ({ agent_id, name, accepted: 0, dismissed: 0, pending: 0, recent: [], ...over }) as AgentStatsRow;

describe("Agent Performance helpers", () => {
  it("gives every 'By agent' slice its own colour and names the deleted agent's runs (CI-AC32)", () => {
    // ids chosen so both agents would get the same tile colour without the de-duplication
    const agents = [agentRow("a-sec", "Security Reviewer"), agentRow("a-perf", "Performance Reviewer")];
    const segments = agentCostSegments(
      {
        agents,
        cost_by_agent: [
          { label: "Security Reviewer", usd: 5.68 },
          { label: "Performance Reviewer", usd: 2.34 },
          { label: "Deleted agent", usd: 0.72 },
          { label: "Free agent", usd: 0 },
        ],
      },
      "Removed agent",
    );
    expect(segments.map((s) => s.label)).toEqual([
      "Security Reviewer",
      "Performance Reviewer",
      "Removed agent",
    ]);
    expect(new Set(segments.map((s) => s.color)).size).toBe(3);

    const models = modelCostSegments(
      [
        { label: "gpt-4.1", usd: 6.1 },
        { label: "Unknown model", usd: 0.2 },
      ],
      "No model recorded",
    );
    expect(models.map((s) => s.label)).toEqual(["gpt-4.1", "No model recorded"]);
  });

  it("pools triage over agents and averages the last runs over known values only (CI-AC30, CI-AC31)", () => {
    expect(
      pooledTriage([
        agentRow("a", "A", { accepted: 39, dismissed: 11, pending: 12 }),
        agentRow("b", "B", { accepted: 16, dismissed: 9, pending: 3 }),
      ]),
    ).toEqual({ accepted: 55, dismissed: 20, untriaged: 15 });

    const summary = recentSummary([
      { ran_at: "2026-12-20T10:00:00Z", duration_ms: 7200, cost_usd: null },
      { ran_at: "2026-12-19T10:00:00Z", duration_ms: 7000, cost_usd: 0.05 },
    ]);
    expect(summary).toEqual({ count: 2, avgDurationMs: 7100, avgCostUsd: 0.05, durationsSec: [7, 7.2] });
  });
});
