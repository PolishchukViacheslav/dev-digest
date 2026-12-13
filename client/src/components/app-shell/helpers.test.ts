import { describe, expect, it } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor", () => {
  it("`/repos/r1/tour` → onboarding-tour; `/onboarding` → not onboarding-tour", () => {
    expect(activeKeyFor("/repos/r1/tour")).toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/context")).toBe("context");
  });
});
