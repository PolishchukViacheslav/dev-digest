import { describe, expect, it } from "vitest";
import type { CiInstallation } from "@devdigest/shared";
import { activeInstallCount, relativeAge, updateTarget } from "./helpers";

const inst = (over: Partial<CiInstallation>) =>
  ({ repo: "a/b", target_type: "gha", status: "active", update_available: false, ...over }) as CiInstallation;

describe("CiTab helpers", () => {
  it("counts merged and manual installations as active", () => {
    expect(
      activeInstallCount([
        inst({}),
        inst({ status: "manual" }),
        inst({ status: "pr_open" }),
        inst({ status: "pr_closed" }),
      ]),
    ).toBe(2);
  });

  it("re-exports the first outdated installation, else the first one", () => {
    expect(
      updateTarget([
        inst({ repo: "a/one" }),
        inst({ repo: "a/two", target_type: "cli", update_available: true }),
      ]),
    ).toEqual({
      repo: "a/two",
      target: "cli",
    });
    expect(updateTarget([inst({ repo: "a/one" })])).toEqual({ repo: "a/one", target: "gha" });
    expect(updateTarget([])).toBeNull();
  });

  it("gives an age in minutes, hours or days", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(relativeAge("2026-12-20T11:59:30Z", now)).toEqual({ unit: "now", n: 0 });
    expect(relativeAge("2026-12-20T11:56:00Z", now)).toEqual({ unit: "m", n: 4 });
    expect(relativeAge("2026-12-20T10:30:00Z", now)).toEqual({ unit: "h", n: 1 });
    expect(relativeAge("2026-12-17T12:00:00Z", now)).toEqual({ unit: "d", n: 3 });
    expect(relativeAge("garbage", now)).toEqual({ unit: "now", n: 0 });
  });
});
