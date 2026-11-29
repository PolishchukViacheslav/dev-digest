import { describe, expect, it } from "vitest";
import { classifyFile, groupFiles } from "./helpers";

describe("classifyFile — path → role (first matching rule wins)", () => {
  it.each([
    ["server/src/modules/reviews/service.ts", "core"],
    ["client/src/app/page.tsx", "core"],
    ["pnpm-lock.yaml", "boilerplate"],
    ["client/pnpm-lock.yaml", "boilerplate"],
    ["package-lock.json", "boilerplate"],
    ["dist/index.js", "boilerplate"],
    ["src/api.generated.ts", "boilerplate"],
    // snapshot rule sits above the tests rule
    ["src/__tests__/__snapshots__/x.snap", "boilerplate"],
    ["server/test/triage-helpers.test.ts", "tests"],
    ["client/src/lib/format.test.ts", "tests"],
    ["server/src/x.it.test.ts", "tests"],
    ["e2e/flows/review.ts", "tests"],
    // tests rule sits above docs → a README inside e2e/ is tests (deliberate)
    ["e2e/README.md", "tests"],
    ["client/src/components/triage-list/index.ts", "wiring"],
    ["client/next.config.ts", "wiring"],
    ["tsconfig.base.json", "wiring"],
    [".github/workflows/ci.yml", "wiring"],
    // .claude/** sits above docs → agent/skill markdown is wiring
    [".claude/skills/security/SKILL.md", "wiring"],
    ["docs/plans/smart-diff.md", "docs"],
    ["README.md", "docs"],
    ["server/CLAUDE.md", "docs"],
    ["LICENSE", "docs"],
  ])("%s → %s", (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });
});

describe("groupFiles", () => {
  it("returns the five groups in fixed order, keeping GitHub order inside a group", () => {
    const f = (path: string) => ({ path, additions: 1, deletions: 0, patch: null });
    const groups = groupFiles([f("README.md"), f("b.ts"), f("pnpm-lock.yaml"), f("a.ts")]);
    expect(groups.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(groups[0].files.map((x) => x.path)).toEqual(["b.ts", "a.ts"]);
    expect(groups[4].files.map((x) => x.path)).toEqual(["pnpm-lock.yaml"]);
  });
});
