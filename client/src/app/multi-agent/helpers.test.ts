import { describe, expect, it } from "vitest";
import { AGENT_PALETTE } from "./constants";
import { makeColumn, makeRun } from "./fixtures";
import { agentColor, agentOrderIds, totalCost } from "./helpers";

describe("agent colour order (DEC9)", () => {
  it("keeps the agents in the order the list returns them (creation order), not in id order", () => {
    // GET /agents answers oldest first; these random ids sort the other way round
    const agents = [{ id: "f3c1" }, { id: "9b20" }, { id: "07aa" }];
    // Expect: the order is the list order, untouched
    expect(agentOrderIds(agents)).toEqual(["f3c1", "9b20", "07aa"]);
    // Expect: no agents (not loaded yet) is an empty order
    expect(agentOrderIds(undefined)).toEqual([]);
  });

  it("gives each agent the palette colour of its position, wrapping after five, and a column fallback when unlisted", () => {
    const order = agentOrderIds([
      { id: "f3c1" },
      { id: "9b20" },
      { id: "07aa" },
      { id: "x4" },
      { id: "x5" },
      { id: "x6" },
    ]);
    // Expect: the oldest agent gets the first colour, the next ones the following colours
    expect(agentColor("f3c1", order, 9)).toBe(AGENT_PALETTE[0]);
    expect(agentColor("07aa", order, 9)).toBe(AGENT_PALETTE[2]);
    // Expect: the sixth agent wraps around to the first colour
    expect(agentColor("x6", order, 9)).toBe(AGENT_PALETTE[0]);
    // Expect: an agent no longer listed falls back to its column position
    expect(agentColor("gone", order, 1)).toBe(AGENT_PALETTE[1]);
  });
});

describe("totalCost (MAR-AC23)", () => {
  it("is a lower bound naming the agents of unknown cost when only part of the cost is known", () => {
    const run = makeRun({
      total_cost_usd: 0.06,
      cost_complete: false,
      columns: [
        makeColumn("r1", "a1", "Security", { cost_usd: 0.06 }),
        makeColumn("r2", "a2", "Style", { cost_usd: null, status: "failed" }),
      ],
    });
    // Expect: the known sum, flagged partial, with the agent whose cost is unknown
    expect(totalCost(run)).toEqual({ kind: "partial", usd: 0.06, unknownAgents: ["Style"] });
    // Expect: no known cost at all reads as unknown; a complete cost as exact
    expect(totalCost(makeRun({ total_cost_usd: null, cost_complete: false }))).toEqual({ kind: "unknown" });
    expect(totalCost(makeRun())).toEqual({ kind: "exact", usd: 0.12 });
  });
});
