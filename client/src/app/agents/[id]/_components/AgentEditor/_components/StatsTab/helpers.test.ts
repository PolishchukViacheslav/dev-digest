import { describe, expect, it } from "vitest";
import {
  bucketLabel,
  bucketRange,
  categorySegments,
  categoryTotal,
  formatRunStamp,
  formatTokenTotal,
  percentOf,
} from "./helpers";

describe("StatsTab helpers", () => {
  it("formats the run time as local YYYY-MM-DD HH:mm and token totals without rounding small counts to 0K", () => {
    const local = new Date(2026, 5, 1, 9, 4);
    expect(formatRunStamp(local.toISOString())).toBe("2026-06-01 09:04");
    expect(formatRunStamp("not a date")).toBe("not a date");
    expect(formatTokenTotal(512)).toBe("512");
    expect(formatTokenTotal(16200)).toBe("16.2K");
    expect(formatTokenTotal(null)).toBe("—");
  });

  it("colours known categories as designed, keeps empty ones in the legend and shares add up from the total", () => {
    const rows = [
      { category: "security", count: 48 },
      { category: "docs", count: 2 },
      { category: "test", count: 0 },
    ];
    expect(categorySegments(rows)).toEqual([
      { label: "security", value: 48, color: "var(--crit)" },
      { label: "docs", value: 2, color: expect.any(String) },
      { label: "test", value: 0, color: "var(--ok)" },
    ]);
    expect(categoryTotal(rows)).toBe(50);
    expect(percentOf(48, 50)).toBe(96);
    expect(percentOf(0, 0)).toBe(0);
  });

  it("gives categories without a designed colour colours no other slice of the donut uses, and never grey", () => {
    const rows = [
      { category: "security", count: 20 },
      { category: "performance", count: 12 },
      { category: "bug", count: 9 },
      { category: "tests", count: 6 },
      { category: "style", count: 4 },
      { category: "docs", count: 2 },
    ];
    const colors = categorySegments(rows).map((seg) => seg.color);
    // designed colours stay as they are
    expect(colors[0]).toBe("var(--crit)");
    expect(colors[2]).toBe("var(--warn)");
    expect(colors[4]).toBe("var(--accent)");
    // every slice of this donut has its own colour, none of them grey
    expect(new Set(colors).size).toBe(rows.length);
    expect(colors).not.toContain("var(--info)");
    expect(colors).not.toContain("var(--text-muted)");
  });

  it("labels the six parts h/d/w by the series unit and words their range in UTC, the end being exclusive", () => {
    expect(bucketLabel("hour", 0)).toBe("h1");
    expect(bucketLabel("day", 5)).toBe("d6");
    expect(bucketLabel("week", 2)).toBe("w3");

    const part = (start: string, end: string) => ({
      start,
      end,
      in_progress: false,
      upcoming: false,
      CRITICAL: 0,
      WARNING: 0,
      SUGGESTION: 0,
    });
    expect(bucketRange(part("2026-12-27T00:00:00.000Z", "2026-12-27T04:00:00.000Z"), "hour")).toBe(
      "Dec 27 00:00–04:00 UTC",
    );
    expect(bucketRange(part("2026-11-28T00:00:00.000Z", "2026-12-03T00:00:00.000Z"), "day")).toBe(
      "Nov 28 – Dec 2",
    );
    expect(bucketRange(part("2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"), "day")).toBe("Dec 1");
  });
});
