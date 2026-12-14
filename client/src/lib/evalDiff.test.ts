import { describe, expect, it } from "vitest";
import { diffFiles, firstAddedLine, touchesAddedLine } from "./evalDiff";

const TWO_FILES = [
  "diff --git a/src/old.ts b/src/old.ts",
  "--- a/src/old.ts",
  "+++ /dev/null",
  "@@ -1,1 +0,0 @@",
  "-gone",
  "--- src/a.ts",
  "+++ src/a.ts\t2026-12-14 10:00:00",
  "@@ -1,2 +1,2 @@",
  "-x",
  " y",
  "+z",
  "--- a/src/b.ts",
  "+++ b/src/b.ts",
  "@@ -5,2 +5,4 @@",
  " a",
  "+--- not a header",
  "++++ b/not-a-file.ts",
  " b",
].join("\n");

describe("evalDiff", () => {
  it("reads files from ---/+++ pairs outside hunks, with or without b/, skipping deleted files", () => {
    expect(diffFiles(TWO_FILES)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(diffFiles("+++ b/src/a.ts\n@@ -1 +1 @@\n+x")).toEqual([]);
    expect(diffFiles("")).toEqual([]);
  });

  it("checks a range against the added lines of that file only", () => {
    expect(touchesAddedLine(TWO_FILES, "src/a.ts", 2, 2)).toBe(true);
    expect(touchesAddedLine(TWO_FILES, "src/a.ts", 1, 1)).toBe(false);
    // `+--- …` and `++++ …` inside a hunk are added lines 6 and 7 of src/b.ts, not headers.
    expect(touchesAddedLine(TWO_FILES, "src/b.ts", 6, 7)).toBe(true);
    expect(touchesAddedLine(TWO_FILES, "src/b.ts", 2, 2)).toBe(false);
    expect(touchesAddedLine(TWO_FILES, "src/missing.ts", 1, 100)).toBe(false);
  });

  it("points the skeleton at the first added line, else line 1 of the first file", () => {
    expect(firstAddedLine(TWO_FILES)).toEqual({ file: "src/a.ts", line: 2 });
    expect(firstAddedLine("--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,0 @@\n-y")).toEqual({ file: "x.ts", line: 1 });
    expect(firstAddedLine("")).toEqual({ file: "", line: 1 });
  });
});
