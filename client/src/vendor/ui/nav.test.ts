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
});
