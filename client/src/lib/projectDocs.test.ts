import { describe, expect, it } from "vitest";
import { filterDocsByPath } from "./projectDocs";

const docs = [{ path: "docs/API.md" }, { path: "specs/auth/login.md" }, { path: "client/docs/README.md" }];

describe("filterDocsByPath", () => {
  it("matches a substring of the full path, ignoring case and surrounding spaces", () => {
    expect(filterDocsByPath(docs, "  api ").map((d) => d.path)).toEqual(["docs/API.md"]);
    expect(filterDocsByPath(docs, "DOCS/").map((d) => d.path)).toEqual([
      "docs/API.md",
      "client/docs/README.md",
    ]);
    expect(filterDocsByPath(docs, "nothing")).toEqual([]);
  });

  it("keeps every document for a blank query", () => {
    expect(filterDocsByPath(docs, "   ")).toHaveLength(3);
  });
});
