import { describe, expect, it } from "vitest";
import { categorySegments, formatRunStamp, formatTokenTotal } from "./helpers";

describe("StatsTab helpers", () => {
  it("formats the run time as local YYYY-MM-DD HH:mm and token totals without rounding small counts to 0K", () => {
    const local = new Date(2026, 5, 1, 9, 4);
    expect(formatRunStamp(local.toISOString())).toBe("2026-06-01 09:04");
    expect(formatRunStamp("not a date")).toBe("not a date");
    expect(formatTokenTotal(512)).toBe("512");
    expect(formatTokenTotal(16200)).toBe("16.2K");
    expect(formatTokenTotal(null)).toBe("—");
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
