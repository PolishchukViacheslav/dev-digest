import { describe, expect, it } from "vitest";
import { categorySegments, formatRunStamp, formatTokenTotal, runTraceHref } from "./helpers";

const run = {
  run_id: "r1",
  ran_at: "2026-06-01T09:14:00Z",
  source: "ci" as const,
  repo: "acme/payments-api",
  pr_number: 482,
  tokens: 16200,
  cost_usd: 0.06,
  findings_count: 3,
  status: "done",
};

describe("StatsTab helpers", () => {
  it("formats the run time as local YYYY-MM-DD HH:mm and token totals without rounding small counts to 0K", () => {
    const local = new Date(2026, 5, 1, 9, 4);
    expect(formatRunStamp(local.toISOString())).toBe("2026-06-01 09:04");
    expect(formatRunStamp("not a date")).toBe("not a date");
    expect(formatTokenTotal(512)).toBe("512");
    expect(formatTokenTotal(16200)).toBe("16.2K");
    expect(formatTokenTotal(null)).toBe("—");
  });

  it("links a run's trace on its PR page only when the repository is imported", () => {
    const repos = new Map([["acme/payments-api", "repo-1"]]);
    expect(runTraceHref(run, repos)).toBe("/repos/repo-1/pulls/482?trace=r1");
    expect(runTraceHref({ ...run, repo: "other/repo" }, repos)).toBeNull();
    expect(runTraceHref({ ...run, pr_number: null }, repos)).toBeNull();
  });

  it("colours known categories as designed and leaves out empty ones", () => {
    const segments = categorySegments([
      { category: "security", count: 48 },
      { category: "docs", count: 2 },
      { category: "test", count: 0 },
    ]);
    expect(segments).toEqual([
      { label: "security", value: 48, color: "var(--crit)" },
      { label: "docs", value: 2, color: expect.any(String) },
    ]);
  });
});
