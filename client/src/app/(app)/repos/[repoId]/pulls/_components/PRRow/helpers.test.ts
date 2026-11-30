import { describe, it, expect } from "vitest";
import { relativeTime, sizeOf } from "./helpers";

const changed = (additions: number, deletions: number) => ({ additions, deletions });

describe("sizeOf", () => {
  it.each([
    [0, 0, "S"],
    [90, 9, "S"],
    [90, 10, "M"],
    [399, 0, "M"],
    [200, 200, "L"],
  ])("+%i −%i is %s", (additions, deletions, size) => {
    expect(sizeOf(changed(additions, deletions))).toEqual({ size, lines: additions + deletions });
  });
});

describe("relativeTime", () => {
  const NOW = Date.parse("2026-11-29T10:00:00Z");
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const MINUTE = 60_000;

  it.each([
    ["under half a minute", ago(29_000), "now"],
    ["a few minutes", ago(5 * MINUTE), "5m"],
    ["59 minutes", ago(59 * MINUTE), "59m"],
    ["an hour", ago(60 * MINUTE), "1h"],
    ["23 hours", ago(23 * 60 * MINUTE), "23h"],
    ["a day", ago(24 * 60 * MINUTE), "1d"],
    ["ten days", ago(10 * 24 * 60 * MINUTE), "10d"],
    ["a date after the fetch time (clock skew)", ago(-5 * MINUTE), "now"],
  ])("%s → %s", (_case, iso, label) => {
    expect(relativeTime(iso, NOW)).toBe(label);
  });

  it("shows a dash for a missing or unparseable date", () => {
    expect(relativeTime(null, NOW)).toBe("—");
    expect(relativeTime(undefined, NOW)).toBe("—");
    expect(relativeTime("yesterday", NOW)).toBe("—");
  });
});
