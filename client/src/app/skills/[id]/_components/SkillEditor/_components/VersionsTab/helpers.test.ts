import { describe, expect, it } from "vitest";
import { diffLines } from "./helpers";

describe("diffLines", () => {
  it("keeps unchanged lines and marks an inserted line, not everything after it", () => {
    expect(diffLines("a\nb\nc", "a\nnew\nb\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "add", text: "new" },
      { kind: "same", text: "b" },
      { kind: "same", text: "c" },
    ]);
  });

  it("shows a changed line as removed then added", () => {
    expect(diffLines("rule: x\nend", "rule: y\nend")).toEqual([
      { kind: "del", text: "rule: x" },
      { kind: "add", text: "rule: y" },
      { kind: "same", text: "end" },
    ]);
  });

  it("handles removals at the end and identical bodies", () => {
    expect(diffLines("a\nb", "a")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
    ]);
    expect(diffLines("same", "same")).toEqual([{ kind: "same", text: "same" }]);
  });
});
