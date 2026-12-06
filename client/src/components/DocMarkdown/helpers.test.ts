import { describe, expect, it } from "vitest";
import { docUrlTransform } from "./helpers";

describe("docUrlTransform", () => {
  it.each([
    ["https://example.com/a", "https://example.com/a"],
    ["http://example.com", "http://example.com"],
    ["mailto:a@b.c", "mailto:a@b.c"],
    ["../other.md", "../other.md"],
    ["#section", "#section"],
    ["javascript:alert(1)", ""],
    ["data:text/html,x", ""],
    ["//evil.tld/x", ""],
    ["/\\evil.tld/x", ""],
    ["file:///etc/passwd", ""],
  ])("%s → %s", (input, expected) => {
    expect(docUrlTransform(input)).toBe(expected);
  });
});
