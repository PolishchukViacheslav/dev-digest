import { describe, expect, it } from "vitest";
import type { ProjectDoc } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import {
  defaultRepoId,
  docUrlTransform,
  filterAvailable,
  moveItem,
  toSaveError,
  totalTokens,
} from "./helpers";

const doc = (path: string, tokens: number | null, status: ProjectDoc["status"] = "ok"): ProjectDoc => ({
  path,
  type: "docs",
  tokens,
  status,
  used_by: 0,
});

describe("project doc picker helpers", () => {
  it("defaultRepoId picks the latest sync, treats never-synced as oldest", () => {
    expect(defaultRepoId([])).toBeNull();
    expect(
      defaultRepoId([
        { id: "a", last_polled_at: null },
        { id: "b", last_polled_at: "2026-12-01T10:00:00Z" },
        { id: "c", last_polled_at: "2026-12-05T10:00:00Z" },
      ]),
    ).toBe("c");
    expect(
      defaultRepoId([
        { id: "a", last_polled_at: null },
        { id: "b", last_polled_at: null },
      ]),
    ).toBe("a");
  });

  it("totalTokens counts each readable path in the repo once, inherited included", () => {
    const docs = [doc("a.md", 100), doc("b.md", 200), doc("big.md", null, "too_large")];
    const inherited = [
      { path: "b.md", skill_id: "s1", skill_name: "rubric" },
      { path: "c.md", skill_id: "s1", skill_name: "rubric" },
    ];
    // a + b (once, also inherited); c is not in the repo; big.md is unreadable.
    expect(totalTokens(docs, ["a.md", "b.md", "gone.md", "big.md"], inherited)).toBe(300);
  });

  it("filterAvailable drops attached paths and matches case-insensitively", () => {
    const docs = [doc("docs/Alpha.md", 1), doc("docs/beta.md", 1), doc("specs/a.md", 1)];
    expect(filterAvailable(docs, new Set(["specs/a.md"]), "ALPHA").map((d) => d.path)).toEqual([
      "docs/Alpha.md",
    ]);
    expect(filterAvailable(docs, new Set(["specs/a.md"]), "").map((d) => d.path)).toEqual([
      "docs/Alpha.md",
      "docs/beta.md",
    ]);
  });

  it("moveItem moves and clamps", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });

  it("toSaveError reads the rejected paths from a 422 and tolerates other errors", () => {
    expect(toSaveError(null)).toBeNull();
    const rejected = new ApiError("bad", 422, "validation", {
      paths: [{ path: "docs/x.md", reason: "not a regular file" }, { nope: 1 }],
    });
    expect(toSaveError(rejected)).toEqual({ reasons: [{ path: "docs/x.md", reason: "not a regular file" }] });
    expect(toSaveError(new ApiError("down", 0))).toEqual({ reasons: [] });
    expect(toSaveError(new Error("x"))).toEqual({ reasons: [] });
  });

  it("docUrlTransform refuses protocol-relative and script targets", () => {
    expect(docUrlTransform("//evil.tld/x")).toBe("");
    expect(docUrlTransform("/\\evil.tld")).toBe("");
    expect(docUrlTransform("javascript:alert(1)")).toBe("");
    expect(docUrlTransform("data:text/html,x")).toBe("");
    expect(docUrlTransform("https://example.com/a")).toBe("https://example.com/a");
    expect(docUrlTransform("./a.md")).toBe("./a.md");
  });
});
