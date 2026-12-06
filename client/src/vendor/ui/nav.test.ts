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
});
