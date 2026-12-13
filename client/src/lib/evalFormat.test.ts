import { describe, expect, it } from "vitest";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatCost } from "./format";
import { deltaLabel, deltaPts, formatPct, latestFinished, passLabel, previousFinished } from "./evalFormat";

const run = (id: string, status: EvalRunSummary["status"]) => ({ id, status }) as EvalRunSummary;

describe("evalFormat", () => {
  it("renders ratios as integer %, null as —, and unknown cost as —", () => {
    expect(formatPct(0.8234)).toBe("82%");
    expect(formatPct(1)).toBe("100%");
    expect(formatPct(null)).toBe("—");
    expect(formatCost(null)).toBe("—");
    expect(passLabel({ passed: 17, scored: 20 })).toBe("17/20");
    expect(passLabel(null)).toBe("—");
  });

  it("carries ▲/▼ and a sign in deltas, measured on rounded percentages", () => {
    expect(deltaPts(0.824, 0.784)).toBe(4);
    expect(deltaPts(0.5, null)).toBeNull();
    expect(deltaLabel(4)).toBe("▲ 4 pts");
    expect(deltaLabel(-2)).toBe("▼ 2 pts");
    expect(deltaLabel(0)).toBe("± 0 pts");
  });

  it("picks the latest and previous finished runs, skipping a running one", () => {
    const runs = [run("c", "running"), run("b", "completed"), run("a", "failed")];
    expect(latestFinished(runs)?.id).toBe("b");
    expect(previousFinished(runs)?.id).toBe("a");
    expect(latestFinished([run("c", "running")])).toBeNull();
  });
});
