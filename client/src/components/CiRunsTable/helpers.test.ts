import { describe, expect, it } from "vitest";
import { formatCiCost, formatDurationS, formatRunTimestamp, safeActionsUrl, skippedReasons } from "./helpers";

describe("CiRunsTable helpers", () => {
  it("formats the timestamp as YYYY-MM-DD HH:mm in local time and keeps an unparsable value", () => {
    expect(formatRunTimestamp(new Date(2026, 0, 5, 7, 3).toISOString())).toBe("2026-01-05 07:03");
    expect(formatRunTimestamp("not a date")).toBe("not a date");
  });

  it("formats duration and cost, with null for unknown values", () => {
    expect(formatDurationS(7)).toBe("7s");
    expect(formatDurationS(0)).toBeNull();
    expect(formatDurationS(null)).toBeNull();
    expect(formatCiCost(0.07)).toBe("$0.07");
    expect(formatCiCost(0.004)).toBe("$0.004");
    expect(formatCiCost(0)).toBe("$0.00");
    expect(formatCiCost(null)).toBeNull();
  });

  it("accepts only GitHub Actions URLs and lists non-zero skip reasons in order", () => {
    expect(safeActionsUrl("https://github.com/a/b/actions/runs/1")).toBe(
      "https://github.com/a/b/actions/runs/1",
    );
    expect(safeActionsUrl("https://evil.example/x")).toBeNull();
    expect(safeActionsUrl("")).toBeNull();
    expect(
      skippedReasons({
        accepted: 1,
        skipped: { rejected: 2, artifact_missing: 0, artifact_expired: 1, github_error: 0 },
        degraded: false,
        message: null,
      }),
    ).toEqual([
      { reason: "rejected", count: 2 },
      { reason: "artifact_expired", count: 1 },
    ]);
  });
});
