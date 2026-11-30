import { describe, it, expect } from "vitest";
import type { PrReviewComment } from "@devdigest/shared";
import { buildThreads, commentTargetFor, keysForLine, lineKey, partitionThreads } from "./comments";
import type { Line } from "./helpers";

function comment(id: number, created_at: string, over: Partial<PrReviewComment> = {}): PrReviewComment {
  return {
    id,
    path: "src/a.ts",
    line: 12,
    original_line: 12,
    side: "RIGHT",
    body: `comment ${id}`,
    user: "dev",
    created_at,
    html_url: `https://github.com/acme/api/pull/1#discussion_r${id}`,
    in_reply_to_id: null,
    is_outdated: false,
    ...over,
  };
}

const ids = (cs: PrReviewComment[]) => cs.map((c) => c.id);

describe("buildThreads", () => {
  it("groups replies under their root, oldest first, and anchors the thread where the root is", () => {
    const threads = buildThreads([
      comment(3, "2026-11-29T10:05:00Z", { in_reply_to_id: 1, line: null }),
      comment(1, "2026-11-29T10:00:00Z", { line: 7, side: "LEFT" }),
      comment(2, "2026-11-29T10:02:00Z", { in_reply_to_id: 1, line: null }),
      comment(9, "2026-11-29T09:00:00Z", { line: 20 }),
    ]);

    expect(threads.map((th) => ({ ...th, comments: ids(th.comments) }))).toEqual([
      { rootId: 1, comments: [1, 2, 3], line: 7, side: "LEFT", isOutdated: false },
      { rootId: 9, comments: [9], line: 20, side: "RIGHT", isOutdated: false },
    ]);
  });

  it("marks a thread outdated when GitHub can no longer place its root (line null)", () => {
    const [thread] = buildThreads([comment(1, "2026-11-29T10:00:00Z", { line: null, is_outdated: true })]);
    expect(thread).toMatchObject({ rootId: 1, line: null, isOutdated: true });
  });

  it("keeps replies whose root is gone as one thread, anchored on the oldest reply", () => {
    const [thread] = buildThreads([
      comment(5, "2026-11-29T10:05:00Z", { in_reply_to_id: 4, line: 30 }),
      comment(6, "2026-11-29T10:01:00Z", { in_reply_to_id: 4, line: 31 }),
    ]);
    expect(thread).toMatchObject({ rootId: 4, line: 31 });
    expect(ids(thread?.comments ?? [])).toEqual([6, 5]);
  });
});

describe("keysForLine / commentTargetFor", () => {
  const add: Line = { kind: "add", text: "x", newNo: 5 };
  const del: Line = { kind: "del", text: "x", oldNo: 4 };
  const ctx: Line = { kind: "ctx", text: "x", oldNo: 3, newNo: 6 };
  const hunk: Line = { kind: "hunk", text: "@@ -1 +1 @@" };

  it.each([
    ["an added line", add, ["RIGHT:5"], { line: 5, side: "RIGHT" }],
    ["a removed line", del, ["LEFT:4"], { line: 4, side: "LEFT" }],
    ["a context line", ctx, ["RIGHT:6", "LEFT:3"], { line: 6, side: "RIGHT" }],
    ["a hunk header", hunk, [], null],
  ])("%s hosts threads on %j and takes a new comment on %j", (_name, ln, keys, target) => {
    expect(keysForLine(ln)).toEqual(keys);
    expect(commentTargetFor(ln)).toEqual(target);
  });

  it("lineKey is null without a line number", () => {
    expect(lineKey("RIGHT", 3)).toBe("RIGHT:3");
    expect(lineKey("LEFT", null)).toBeNull();
    expect(lineKey("LEFT", undefined)).toBeNull();
  });
});

describe("partitionThreads", () => {
  it("puts a thread on its rendered line, and the rest (no line, or a line outside this patch) in outdated", () => {
    const threads = buildThreads([
      comment(1, "2026-11-29T10:00:00Z", { line: 5 }),
      comment(2, "2026-11-29T10:01:00Z", { line: 5 }),
      comment(3, "2026-11-29T10:02:00Z", { line: 4, side: "LEFT" }),
      comment(4, "2026-11-29T10:03:00Z", { line: 99 }),
      comment(5, "2026-11-29T10:04:00Z", { line: null }),
    ]);

    const { matched, outdated } = partitionThreads(threads, new Set(["RIGHT:5", "LEFT:4", "RIGHT:4"]));

    expect([...matched].map(([key, list]) => [key, list.map((th) => th.rootId)])).toEqual([
      ["RIGHT:5", [1, 2]],
      ["LEFT:4", [3]],
    ]);
    expect(outdated.map((th) => th.rootId)).toEqual([4, 5]);
  });
});
