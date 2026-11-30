import { describe, expect, it } from "vitest";
import type { Skill } from "@devdigest/shared";
import { filterSkills, isValidSkillName, toSkillSlug } from "./helpers";

const skill = (name: string, description = ""): Skill => ({
  id: name,
  name,
  description,
  type: "rubric",
  source: "manual",
  body: "# rule",
  enabled: true,
  version: 1,
});

describe("toSkillSlug", () => {
  it("turns a title into a valid skill name", () => {
    expect(toSkillSlug("PR Quality Rubric")).toBe("pr-quality-rubric");
    expect(toSkillSlug("  Café — naming_rules!! ")).toBe("cafe-naming-rules");
    expect(isValidSkillName(toSkillSlug("PR Quality Rubric"))).toBe(true);
  });

  it("caps the length without leaving a trailing dash", () => {
    const slug = toSkillSlug(`${"a".repeat(63)} b`);
    expect(slug).toBe("a".repeat(63));
    expect(isValidSkillName(slug)).toBe(true);
  });
});

describe("isValidSkillName", () => {
  it("accepts slugs only", () => {
    expect(isValidSkillName("security-rubric")).toBe(true);
    expect(isValidSkillName("Security Rubric")).toBe(false);
    expect(isValidSkillName("double--dash")).toBe(false);
    expect(isValidSkillName("")).toBe(false);
  });
});

describe("filterSkills", () => {
  it("matches name or description, ignoring case", () => {
    const list = [skill("sql-injection", "Flags raw SQL"), skill("naming", "Use camelCase")];
    expect(filterSkills(list, "SQL").map((s) => s.name)).toEqual(["sql-injection"]);
    expect(filterSkills(list, "camel").map((s) => s.name)).toEqual(["naming"]);
    expect(filterSkills(list, "  ")).toBe(list);
  });
});
