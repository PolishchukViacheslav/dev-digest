import { describe, it, expect } from "vitest";
import { keysForLine } from "./comments";
import { type Line, parsePatch, rovingIndex, worstSeverity } from "./helpers";

describe("parsePatch", () => {
  it("numbers old and new lines from each hunk header", () => {
    const patch = [
      "@@ -1,3 +1,3 @@",
      " a",
      "-b",
      "+B",
      " c",
      "@@ -10,2 +10,3 @@ function tail() {",
      " x",
      "+y",
      " z",
    ].join("\n");

    expect(parsePatch(patch)).toEqual<Line[]>([
      { kind: "hunk", text: "@@ -1,3 +1,3 @@" },
      { kind: "ctx", text: "a", oldNo: 1, newNo: 1 },
      { kind: "del", text: "b", oldNo: 2 },
      { kind: "add", text: "B", newNo: 2 },
      { kind: "ctx", text: "c", oldNo: 3, newNo: 3 },
      { kind: "hunk", text: "@@ -10,2 +10,3 @@ function tail() {" },
      { kind: "ctx", text: "x", oldNo: 10, newNo: 10 },
      { kind: "add", text: "y", newNo: 11 },
      { kind: "ctx", text: "z", oldNo: 11, newNo: 12 },
    ]);
  });

  it("skips the '\\ No newline at end of file' marker and a trailing newline, so no line gets an invented number", () => {
    const lines = parsePatch("@@ -1,2 +1,2 @@\n a\n-b\n+c\n\\ No newline at end of file\n");

    expect(lines).toEqual<Line[]>([
      { kind: "hunk", text: "@@ -1,2 +1,2 @@" },
      { kind: "ctx", text: "a", oldNo: 1, newNo: 1 },
      { kind: "del", text: "b", oldNo: 2 },
      { kind: "add", text: "c", newNo: 2 },
    ]);
    // No comment anchor on line 3, which the file doesn't have.
    expect(lines.flatMap(keysForLine)).toEqual(["RIGHT:1", "LEFT:1", "LEFT:2", "RIGHT:2"]);
  });

  it("keeps an empty context line inside a hunk", () => {
    expect(parsePatch("@@ -1,3 +1,3 @@\n a\n\n b")).toContainEqual({
      kind: "ctx",
      text: "",
      oldNo: 2,
      newNo: 2,
    });
  });

  it("gives no lines for a missing or empty patch (binary or too-large files)", () => {
    expect(parsePatch(null)).toEqual([]);
    expect(parsePatch(undefined)).toEqual([]);
    expect(parsePatch("")).toEqual([]);
  });
});

describe("worstSeverity", () => {
  it("picks CRITICAL over WARNING over SUGGESTION, and null for no findings", () => {
    expect(
      worstSeverity([{ severity: "SUGGESTION" }, { severity: "CRITICAL" }, { severity: "WARNING" }]),
    ).toBe("CRITICAL");
    expect(worstSeverity([{ severity: "SUGGESTION" }, { severity: "WARNING" }])).toBe("WARNING");
    expect(worstSeverity([])).toBeNull();
  });
});

describe("rovingIndex", () => {
  it.each([
    ["ArrowDown", 1, 2],
    ["ArrowDown", 3, 3],
    ["ArrowUp", 1, 0],
    ["ArrowUp", 0, 0],
    ["Home", 2, 0],
    ["End", 0, 3],
    ["Enter", 1, null],
    ["a", 1, null],
  ])("%s from item %i of 4 moves to %s", (key, from, to) => {
    expect(rovingIndex(key, from, 4)).toBe(to);
  });

  it("does nothing for an item that isn't in the list", () => {
    expect(rovingIndex("ArrowDown", -1, 4)).toBeNull();
    expect(rovingIndex("ArrowDown", 0, 0)).toBeNull();
  });
});
