import { describe, expect, it } from "vitest";
import {
  acceptColor,
  acceptRateOf,
  decidedOf,
  isSmallSample,
  agentColor,
  costDelta,
  costDeltaColor,
  formatSeconds,
  formatUsd,
  formatUsdDelta,
  meanOfKnown,
} from "./agentStats";

describe("agentStats helpers", () => {
  it("computes the accept rate over triaged findings only, null without a denominator (CI-AC26)", () => {
    // 39 accepted of 50 triaged
    expect(acceptRateOf(39, 11)).toBeCloseTo(0.78);
    // nothing triaged → no rate, never 0
    expect(acceptRateOf(0, 0)).toBeNull();
    // 60 % is the green threshold (CI-AC35)
    expect(acceptColor(0.6)).toBe("var(--ok)");
    expect(acceptColor(0.59)).toBe("var(--warn)");
  });

  it("formats costs without ever turning an unknown cost into $0, and colours a lower cost green (Q25)", () => {
    expect(formatUsd(null)).toBe("—");
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(8.744)).toBe("$8.74");
    expect(formatUsd(0.04)).toBe("$0.04");
    // the shared app-wide format: up to 3 decimals under $1, tiny positive amounts collapse to <$0.001
    expect(formatUsd(0.00072)).toBe("$0.001");
    expect(formatUsd(0.014)).toBe("$0.014");
    expect(formatUsd(0.00042)).toBe("<$0.001");
    expect(formatUsd(0.000001)).toBe("<$0.001");

    expect(costDelta(0.04, 0.05)).toBeCloseTo(-0.01);
    expect(costDelta(0.04, null)).toBeNull();
    expect(formatUsdDelta(-1.2)).toBe("-$1.20");
    expect(formatUsdDelta(0.3)).toBe("+$0.30");
    expect(costDeltaColor(-0.01)).toBe("var(--ok)");
    expect(costDeltaColor(0.01)).toBe("var(--crit)");
    expect(costDeltaColor(0)).toBe("var(--text-muted)");
  });

  it("counts decided findings and flags a small sample at 1-4 decided, not at 0 and not at 5 (APD-AC12)", () => {
    expect(decidedOf(3, 2)).toBe(5);
    // nothing decided: no rate, so nothing to mark
    expect(isSmallSample(0)).toBe(false);
    expect(isSmallSample(1)).toBe(true);
    expect(isSmallSample(4)).toBe(true);
    // exactly 5 decided is enough
    expect(isSmallSample(5)).toBe(false);
  });

  it("averages known values only, formats seconds and keeps an agent's colour stable", () => {
    expect(meanOfKnown([0.05, null, 0.03])).toBeCloseTo(0.04);
    expect(meanOfKnown([null])).toBeNull();
    expect(formatSeconds(6200)).toBe("6.2");
    expect(formatSeconds(null)).toBe("—");

    // the same id always maps to the same colour (Q18)
    expect(agentColor("a-sec")).toBe(agentColor("a-sec"));
  });
});
