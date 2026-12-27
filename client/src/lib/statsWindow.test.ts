import { describe, expect, it } from "vitest";
import type { StatsWindow } from "@devdigest/shared";
import {
  DEFAULT_STATS_WINDOW,
  captionParts,
  parseWindowSearchParams,
  pickerLabel,
  validateCustomRange,
  windowQueryString,
  windowSearchParams,
} from "./statsWindow";

const TODAY = "2026-12-27";
const NOW = new Date("2026-12-27T15:30:00Z");
const parse = (qs: string) => parseWindowSearchParams(new URLSearchParams(qs), TODAY);

function win(over: Partial<StatsWindow>): StatsWindow {
  return {
    kind: "preset",
    preset_days: 30,
    days: 30,
    from: "2026-11-28",
    to: "2026-12-27",
    start: "2026-11-28T00:00:00.000Z",
    end: "2026-12-27T15:30:00.000Z",
    ends_now: true,
    previous_start: "2026-10-29T00:00:00.000Z",
    series_unit: "day",
    ...over,
  };
}

describe("statsWindow", () => {
  it("round-trips presets and custom ranges through URL params, replacing the other form", () => {
    expect(parse("days=7")).toEqual({ days: 7 });
    expect(parse("from=2026-12-01&to=2026-12-10")).toEqual({ from: "2026-12-01", to: "2026-12-10" });

    // preset -> custom drops days; custom -> preset drops from/to; other params stay
    const custom = windowSearchParams(
      { from: "2026-12-01", to: "2026-12-10" },
      new URLSearchParams("days=7&tab=stats&sort=runs"),
    );
    expect(custom.get("days")).toBeNull();
    expect(custom.get("tab")).toBe("stats");
    expect(parse(custom.toString())).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    const preset = windowSearchParams({ days: 90 }, custom);
    expect(preset.has("from") || preset.has("to")).toBe(false);
    expect(preset.get("sort")).toBe("runs");
    expect(parse(preset.toString())).toEqual({ days: 90 });
    expect(windowQueryString({ days: 1 })).toBe("days=1");
    expect(windowQueryString({ from: "2026-12-01", to: "2026-12-10" })).toBe("from=2026-12-01&to=2026-12-10");
  });

  it("rejects an unparseable date, To before From, To after today (UTC) and more than 366 days", () => {
    expect(validateCustomRange("2026-13-01", "2026-12-10", TODAY)).toBe("date");
    expect(validateCustomRange("2026-02-30", "2026-12-10", TODAY)).toBe("date");
    expect(validateCustomRange("", "2026-12-10", TODAY)).toBe("date");
    // before 1970-01-01 the server cannot store the window, so the client refuses it as a date problem
    expect(validateCustomRange("0001-01-01", "0001-01-01", TODAY)).toBe("date");
    expect(validateCustomRange("2026-12-10", "2026-12-01", TODAY)).toBe("order");
    expect(validateCustomRange("2026-12-01", "2026-12-28", TODAY)).toBe("future");
    expect(validateCustomRange("2025-12-26", "2026-12-27", TODAY)).toBe("tooLong"); // 367 days
    expect(validateCustomRange("2025-12-27", "2026-12-27", TODAY)).toBeNull(); // 366 days
    expect(validateCustomRange("2026-12-27", "2026-12-27", TODAY)).toBeNull(); // 1 day
  });

  it("an invalid URL window falls back to 30 days", () => {
    for (const qs of [
      "days=14",
      "days=7&days=30",
      "days=7&from=2026-12-01&to=2026-12-10",
      "from=2026-12-01",
      "from=2026-12-10&to=2026-12-01",
      "from=2026-12-01&to=2026-12-28",
      "from=nope&to=2026-12-01",
    ]) {
      expect(parse(qs)).toEqual(DEFAULT_STATS_WINDOW);
    }
    expect(parse("")).toEqual({ days: 30 });
  });

  it("captions for a preset, 1 day, a past custom range and a custom range ending today", () => {
    expect(captionParts(win({}), NOW)).toEqual({
      presetDays: 30,
      start: "Nov 28",
      startAtMidnight: false,
      end: null,
    });
    expect(captionParts(win({ days: 1, preset_days: 1, from: "2026-12-27" }), NOW)).toMatchObject({
      presetDays: 1,
      start: "Dec 27",
      startAtMidnight: true,
      end: null,
    });
    expect(
      captionParts(
        win({
          kind: "custom",
          preset_days: null,
          days: 10,
          from: "2026-12-01",
          to: "2026-12-10",
          ends_now: false,
        }),
        NOW,
      ),
    ).toEqual({ presetDays: null, start: "Dec 1", startAtMidnight: false, end: "Dec 10" });
    expect(
      captionParts(win({ kind: "custom", preset_days: null, days: 27, from: "2026-12-01" }), NOW),
    ).toEqual({ presetDays: null, start: "Dec 1", startAtMidnight: false, end: null });
    // a year other than the current UTC year is shown
    expect(captionParts(win({ from: "2025-12-30" }), NOW).start).toBe("Dec 30, 2025");
    expect(pickerLabel({ days: 7 }, NOW).presetDays).toBe(7);
    expect(pickerLabel({ from: "2026-12-01", to: "2026-12-10" }, NOW)).toEqual({
      presetDays: null,
      start: "Dec 1",
      end: "Dec 10",
    });
  });
});
