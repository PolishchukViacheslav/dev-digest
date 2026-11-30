import { describe, it, expect } from "vitest";
import type { FindingRecord, PrMeta, Severity } from "@devdigest/shared";
import {
  confidentFindings,
  countBySeverity,
  lineLabel,
  toEpochMs,
  toPullSort,
  visibleFindings,
  visiblePulls,
} from "./helpers";

function mk(id: string, severity: Severity, confidence = 0.9): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: id,
    file: "src/a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "",
    suggestion: null,
    confidence,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };
}

const ids = (fs: FindingRecord[]) => fs.map((f) => f.id);

const FINDINGS = [
  mk("s1", "SUGGESTION"),
  mk("w1", "WARNING"),
  mk("c1", "CRITICAL"),
  mk("w-low", "WARNING", 0.5),
  mk("c2", "CRITICAL"),
];

describe("countBySeverity", () => {
  it("counts every level", () => {
    expect(countBySeverity(FINDINGS)).toEqual({ CRITICAL: 2, WARNING: 2, SUGGESTION: 1 });
  });

  it("returns 0 for levels with no findings", () => {
    expect(countBySeverity([mk("w1", "WARNING")])).toEqual({ CRITICAL: 0, WARNING: 1, SUGGESTION: 0 });
    expect(countBySeverity([])).toEqual({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
  });
});

describe("confidentFindings", () => {
  it("drops findings under the threshold only when hideLow is on", () => {
    expect(ids(confidentFindings(FINDINGS, false))).toHaveLength(5);
    expect(ids(confidentFindings(FINDINGS, true))).not.toContain("w-low");
  });
});

describe("visibleFindings", () => {
  it("sorts by severity when no severity filter is set", () => {
    expect(ids(visibleFindings(FINDINGS, false))).toEqual(["c1", "c2", "w1", "w-low", "s1"]);
    expect(ids(visibleFindings(FINDINGS, false, null))).toEqual(["c1", "c2", "w1", "w-low", "s1"]);
  });

  it("keeps only the selected severity", () => {
    expect(ids(visibleFindings(FINDINGS, false, "WARNING"))).toEqual(["w1", "w-low"]);
  });

  it("applies hideLow and the severity filter together", () => {
    expect(ids(visibleFindings(FINDINGS, true, "WARNING"))).toEqual(["w1"]);
  });
});

describe("lineLabel", () => {
  it("shows one line, or the range", () => {
    expect(lineLabel({ start_line: 11, end_line: 11 })).toBe("11");
    expect(lineLabel({ start_line: 11, end_line: 15 })).toBe("11-15");
  });
});

describe("toEpochMs", () => {
  it("parses an ISO date and gives 0 for a missing or bad one", () => {
    expect(toEpochMs("2026-11-29T10:00:00Z")).toBe(Date.UTC(2026, 10, 29, 10));
    expect(toEpochMs(null)).toBe(0);
    expect(toEpochMs("not a date")).toBe(0);
  });
});

type ListedPr = Pick<PrMeta, "number" | "title" | "status" | "updated_at">;
const pr = (
  number: number,
  title: string,
  status: PrMeta["status"],
  updated_at: string | null,
): ListedPr => ({
  number,
  title,
  status,
  updated_at,
});

const PULLS: ListedPr[] = [
  pr(490, "Fix flaky rate test", "needs_review", "2026-11-28T09:00:00Z"),
  pr(482, "Add rate limiting to public API endpoints", "needs_review", "2026-11-29T09:00:00Z"),
  pr(483, "Bump dependencies", "reviewed", "2026-11-29T08:00:00Z"),
  pr(470, "Never synced", "merged", null),
];
const numbers = (ps: ListedPr[]) => ps.map((p) => p.number);

describe("visiblePulls", () => {
  it("keeps one status, or every PR for 'all', newest update first (a PR without a date sorts as oldest)", () => {
    expect(numbers(visiblePulls(PULLS, { status: "needs_review", query: "", sort: "newest" }))).toEqual([
      482, 490,
    ]);
    expect(numbers(visiblePulls(PULLS, { status: "all", query: "", sort: "newest" }))).toEqual([
      482, 483, 490, 470,
    ]);
    expect(numbers(visiblePulls(PULLS, { status: "all", query: "", sort: "oldest" }))).toEqual([
      470, 490, 483, 482,
    ]);
    expect(visiblePulls(PULLS, { status: "stale", query: "", sort: "newest" })).toEqual([]);
  });

  it("matches the text in the title (any case, trimmed) or in the PR number", () => {
    expect(numbers(visiblePulls(PULLS, { status: "all", query: "  RATE ", sort: "newest" }))).toEqual([
      482, 490,
    ]);
    expect(numbers(visiblePulls(PULLS, { status: "all", query: "483", sort: "newest" }))).toEqual([483]);
    expect(numbers(visiblePulls(PULLS, { status: "reviewed", query: "rate", sort: "newest" }))).toEqual([]);
  });

  it("doesn't reorder the list it was given", () => {
    const before = numbers(PULLS);
    visiblePulls(PULLS, { status: "all", query: "", sort: "oldest" });
    expect(numbers(PULLS)).toEqual(before);
  });
});

describe("toPullSort", () => {
  it("reads ?sort=, falling back to newest for a missing or unknown value", () => {
    expect(toPullSort("oldest")).toBe("oldest");
    expect(toPullSort("newest")).toBe("newest");
    expect(toPullSort("random")).toBe("newest");
    expect(toPullSort(null)).toBe("newest");
  });
});
