import { describe, expect, it } from "vitest";
import { diffHref, parseFileRef } from "./helpers";

describe("parseFileRef", () => {
  it("reads the first line of a range, a single line, and a bare path", () => {
    expect(parseFileRef("src/a.ts:12-20")).toEqual({ file: "src/a.ts", line: 12 });
    expect(parseFileRef("src/a.ts:7")).toEqual({ file: "src/a.ts", line: 7 });
    expect(parseFileRef("src/a.ts")).toEqual({ file: "src/a.ts", line: null });
    expect(parseFileRef("src/a.ts:abc")).toEqual({ file: "src/a.ts:abc", line: null });
    expect(parseFileRef("src/a.ts:0")).toEqual({ file: "src/a.ts:0", line: null });
  });
});

describe("diffHref", () => {
  it("encodes the path and omits a missing line", () => {
    expect(diffHref("/repos/r/pulls/3", "src/a b.ts", 4)).toBe("/repos/r/pulls/3?tab=diff&file=src%2Fa+b.ts&line=4");
    expect(diffHref("/repos/r/pulls/3", "x.ts", null)).toBe("/repos/r/pulls/3?tab=diff&file=x.ts");
  });
});
