import { describe, expect, it } from "vitest";
import { NAV, resolveHref } from "./nav";

describe("NAV", () => {
  it("lists Project Context in WORKSPACE at /repos/:repoId/context", () => {
    const workspace = NAV.find((g) => g.section === "WORKSPACE");
    const item = workspace?.items.find((i) => i.key === "context");
    expect(item?.label).toBe("Project Context");
    expect(item?.icon).toBe("FileText");
    expect(resolveHref(item?.href ?? "", "r1")).toBe("/repos/r1/context");
  });

  it("Onboarding Tour sits between Pull Requests and Project Context at /repos/:repoId/tour", () => {
    const keys = NAV.find((g) => g.section === "WORKSPACE")?.items.map((i) => i.key) ?? [];
    expect(keys.indexOf("onboarding-tour")).toBe(keys.indexOf("pulls") + 1);
    expect(keys.indexOf("context")).toBe(keys.indexOf("onboarding-tour") + 1);
    const item = NAV.flatMap((g) => g.items).find((i) => i.key === "onboarding-tour");
    expect(item?.label).toBe("Onboarding Tour");
    expect(resolveHref(item?.href ?? "", "r1")).toBe("/repos/r1/tour");
  });

  it("Eval Dashboard sits in the Skills/Conventions nav group after Conventions at /eval, not repo-scoped (EP-AC28)", () => {
    const group = NAV.find((g) => g.items.some((i) => i.key === "conventions"));
    const keys = group?.items.map((i) => i.key) ?? [];
    expect(keys.indexOf("eval")).toBe(keys.indexOf("conventions") + 1);
    const item = group?.items.find((i) => i.key === "eval");
    expect(item?.label).toBe("Eval Dashboard");
    expect(item?.href).toBe("/eval");
    expect(item?.href).not.toContain(":repoId");
  });

  describe("CI-AC34: Nav shows CI Runs and Agent Performance in GLOBAL section", () => {
    it("lists Agent Performance in GLOBAL section at /agent-performance", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      const item = globalGroup?.items.find((i) => i.key === "agent-performance");
      expect(item?.label).toBe("Agent Performance");
      expect(item?.icon).toBe("Activity");
      expect(item?.href).toBe("/agent-performance");
    });

    it("lists CI Runs in GLOBAL section at /ci-runs", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      const item = globalGroup?.items.find((i) => i.key === "ci-runs");
      expect(item?.label).toBe("CI Runs");
      expect(item?.icon).toBe("Workflow");
      expect(item?.href).toBe("/ci-runs");
    });

    it("Agent Performance appears before CI Runs in GLOBAL section", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      const keys = globalGroup?.items.map((i) => i.key) ?? [];
      expect(keys.indexOf("agent-performance")).toBeLessThan(keys.indexOf("ci-runs"));
    });

    it("GLOBAL section exists in NAV", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      expect(globalGroup).toBeDefined();
      expect(globalGroup?.items.length).toBeGreaterThanOrEqual(2);
    });

    it("resolveHref works for /agent-performance (non-repo-scoped)", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      const item = globalGroup?.items.find((i) => i.key === "agent-performance");
      expect(resolveHref(item?.href ?? "", "r1")).toBe("/agent-performance");
    });

    it("resolveHref works for /ci-runs (non-repo-scoped)", () => {
      const globalGroup = NAV.find((g) => g.section === "GLOBAL");
      const item = globalGroup?.items.find((i) => i.key === "ci-runs");
      expect(resolveHref(item?.href ?? "", "r1")).toBe("/ci-runs");
    });
  });
});
