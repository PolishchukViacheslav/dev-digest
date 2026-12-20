import { describe, expect, it } from "vitest";
import { isFiltered, parseRunsFilter, repoOptions, runsFilterSearch, setupCiHref } from "./helpers";

const AGENT = "11111111-1111-4111-8111-111111111111";

describe("CI Runs helpers", () => {
  it("reads valid filters from the URL and drops values the API would refuse", () => {
    expect(
      parseRunsFilter(
        new URLSearchParams(`days=90&agent=${AGENT}&repo=acme/api&status=no_findings&source=gha`),
      ),
    ).toEqual({
      days: 90,
      agent: AGENT,
      repo: "acme/api",
      status: "no_findings",
      source: "gha",
    });
    expect(
      parseRunsFilter(new URLSearchParams("days=14&agent=ag1&repo=nope&status=running&source=circle")),
    ).toEqual({
      days: 7,
      agent: undefined,
      repo: undefined,
      status: undefined,
      source: undefined,
    });
    expect(parseRunsFilter(null).days).toBe(7);
  });

  it("writes filters back without the default period", () => {
    expect(runsFilterSearch({ days: 7 })).toBe("");
    expect(runsFilterSearch({ days: 30, repo: "acme/api", status: "failed" })).toBe(
      "?days=30&repo=acme%2Fapi&status=failed",
    );
    expect(isFiltered({ days: 7 })).toBe(false);
    expect(isFiltered({ days: 7, source: "gha" })).toBe(true);
  });

  it("opens the first enabled agent's CI tab, else the Agents list", () => {
    expect(
      setupCiHref([
        { id: "a", enabled: false },
        { id: "b", enabled: true },
      ]),
    ).toBe("/agents/b?tab=ci");
    expect(setupCiHref([{ id: "a", enabled: false }])).toBe("/agents");
    expect(setupCiHref(undefined)).toBe("/agents");
  });

  it("offers imported, seen and selected repositories once, sorted", () => {
    expect(repoOptions(["b/x", "a/y"], ["a/y", "c/z"], "d/w")).toEqual(["a/y", "b/x", "c/z", "d/w"]);
  });
});
