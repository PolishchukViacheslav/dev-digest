import { describe, expect, it } from "vitest";
import type { SmartDiff } from "@devdigest/shared";
import { classifyFile, findingsByFile, groupFiles, groupFilesBySmartDiff } from "./helpers";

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
    ["__tests__/__snapshots__/x.snap", "boilerplate"],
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

const f = (path: string) => ({ path, additions: 1, deletions: 0, patch: null });

describe("groupFiles", () => {
  it("returns the five groups in fixed order, keeping GitHub order inside a group", () => {
    const groups = groupFiles([f("README.md"), f("b.ts"), f("pnpm-lock.yaml"), f("a.ts")]);
    expect(groups.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(groups[0]?.files.map((x) => x.path)).toEqual(["b.ts", "a.ts"]);
    expect(groups[4]?.files.map((x) => x.path)).toEqual(["pnpm-lock.yaml"]);
  });
});

describe("groupFilesBySmartDiff", () => {
  const smartDiff = (groups: [SmartDiff["groups"][number]["role"], string[]][]): SmartDiff => ({
    groups: groups.map(([role, paths]) => ({
      role,
      files: paths.map((path) => ({ path, additions: 1, deletions: 0, finding_lines: [] })),
    })),
    split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
  });

  it("takes roles and group order from the server, file order from the PR", () => {
    const groups = groupFilesBySmartDiff(
      [f("b.ts"), f("README.md"), f("a.ts")],
      // The server's role wins over the local classifier (README.md → core here).
      smartDiff([
        ["docs", []],
        ["core", ["a.ts", "README.md", "b.ts"]],
      ]),
    );
    expect(groups.map((g) => g.role)).toEqual(["docs", "core", "tests", "wiring", "boilerplate"]);
    expect(groups[1]?.files.map((x) => x.path)).toEqual(["b.ts", "README.md", "a.ts"]);
  });

  it("classifies a path the response doesn't know locally, so no file is dropped", () => {
    const groups = groupFilesBySmartDiff([f("a.ts"), f("pnpm-lock.yaml")], smartDiff([["core", ["a.ts"]]]));
    expect(groups.find((g) => g.role === "boilerplate")?.files.map((x) => x.path)).toEqual([
      "pnpm-lock.yaml",
    ]);
  });

  it("falls back to the local classifier without a response", () => {
    const files = [f("README.md"), f("a.ts")];
    expect(groupFilesBySmartDiff(files, undefined)).toEqual(groupFiles(files));
  });
});

describe("findingsByFile — latest review per agent", () => {
  const finding = (id: string, file: string) => ({
    id,
    file,
    start_line: 1,
    end_line: 1,
    severity: "WARNING",
    category: "bug",
    title: id,
    rationale: "",
    suggestion: null,
    confidence: 0.9,
    review_id: "r",
    accepted_at: null,
    dismissed_at: null,
  });
  const review = (
    id: string,
    agent: string | null,
    created: string,
    files: string[],
    kind: "review" | "summary" = "review",
  ) =>
    ({
      id,
      pr_id: "pr",
      agent_id: agent,
      run_id: null,
      kind,
      verdict: null,
      summary: null,
      score: null,
      model: null,
      created_at: created,
      findings: files.map((f, i) => finding(`${id}-${i}`, f)),
    }) as unknown as import("@devdigest/shared").ReviewRecord;

  it("keeps only the newest review of each agent", () => {
    const map = findingsByFile([
      review("old", "a1", "2026-11-01T00:00:00Z", ["x.ts", "y.ts"]),
      review("new", "a1", "2026-11-02T00:00:00Z", ["x.ts"]),
      review("other", "a2", "2026-11-01T00:00:00Z", ["x.ts"]),
    ]);
    expect(
      map
        .get("x.ts")
        ?.map((f) => f.id)
        .sort(),
    ).toEqual(["new-0", "other-0"]);
    expect(map.has("y.ts")).toBe(false);
  });

  it("ignores summary rows and puts agent-less reviews in one bucket", () => {
    const map = findingsByFile([
      review("sum", "a1", "2026-11-03T00:00:00Z", ["s.ts"], "summary"),
      review("n1", null, "2026-11-01T00:00:00Z", ["n.ts"]),
      review("n2", null, "2026-11-02T00:00:00Z", ["m.ts"]),
    ]);
    expect(map.has("s.ts")).toBe(false);
    expect(map.has("n.ts")).toBe(false);
    expect(map.get("m.ts")?.map((f) => f.id)).toEqual(["n2-0"]);
  });
});
