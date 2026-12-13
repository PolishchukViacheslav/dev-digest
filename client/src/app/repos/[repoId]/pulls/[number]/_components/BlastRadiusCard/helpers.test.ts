import { describe, expect, it } from "vitest";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { GRAPH } from "./constants";
import { edgePath, isHttpUrl, layoutGraph, truncateLabel } from "./helpers";

type Downstream = BlastRadiusResponse["downstream"];

const caller = (name: string, file: string, endpoints: string[] = [], crons: string[] = []) => ({
  name,
  file,
  line: 1,
  rank: 1,
  endpoints,
  crons,
});

const downstream: Downstream = [
  {
    symbol: "a",
    file: "src/a.ts",
    rank: 2,
    callers: [
      caller("one", "src/one.ts", ["GET /x", "GET /y"], ["job"]),
      caller("two", "src/two.ts", ["GET /x"]),
    ],
    endpoints_affected: [],
    crons_affected: [],
  },
  {
    symbol: "b",
    file: "src/b.ts",
    rank: 1,
    callers: [caller("one", "src/one.ts", ["GET /x", "GET /y"], ["job"])],
    endpoints_affected: [],
    crons_affected: [],
  },
  { symbol: "lonely", file: "src/l.ts", rank: 0, callers: [], endpoints_affected: [], crons_affected: [] },
];

describe("layoutGraph", () => {
  it("is empty without callers", () => {
    expect(layoutGraph({ downstream: [] })).toEqual({ width: GRAPH.width, height: 0, nodes: [], edges: [] });
    expect(layoutGraph({ downstream: downstream.slice(2) }).nodes).toEqual([]);
  });

  it("dedupes callers and endpoints, keeps server order, puts crons after endpoints", () => {
    const { nodes } = layoutGraph({ downstream });
    const col = (kinds: string[]) => nodes.filter((n) => kinds.includes(n.kind)).map((n) => n.label);
    expect(col(["symbol"])).toEqual(["a()", "b()"]);
    expect(col(["caller"])).toEqual(["one", "two"]);
    expect(col(["endpoint", "cron"])).toEqual(["GET /x", "GET /y", "job"]);
  });

  it("lays columns left to right, evenly spaced, height grows with the longest column", () => {
    const { nodes, height } = layoutGraph({ downstream });
    const targets = nodes.filter((n) => n.kind === "endpoint" || n.kind === "cron");
    expect(height).toBe(GRAPH.pad * 2 + 3 * GRAPH.nodeHeight + 2 * GRAPH.rowGap);
    const pitch = GRAPH.nodeHeight + GRAPH.rowGap;
    expect(targets.map((n) => n.y)).toEqual([GRAPH.pad, GRAPH.pad + pitch, GRAPH.pad + 2 * pitch]);
    const xs = ["symbol", "caller", "endpoint"].map((k) => nodes.find((n) => n.kind === k)?.x ?? -1);
    expect(xs[0]).toBeLessThan(xs[1] ?? 0);
    expect(xs[1]).toBeLessThan(xs[2] ?? 0);
    // the shorter symbol column is vertically centred
    const symbols = nodes.filter((n) => n.kind === "symbol");
    expect((symbols[0]?.y ?? 0) + (symbols[1]?.y ?? 0) + GRAPH.nodeHeight).toBe(height);
  });

  it("emits one edge per symbol-caller and caller-target pair", () => {
    const { edges } = layoutGraph({ downstream });
    // a->one, a->two, b->one, one->x, one->y, one->job, two->x
    expect(edges).toHaveLength(7);
    expect(new Set(edges.map((e) => e.id)).size).toBe(7);
    for (const e of edges) expect(e.d).toMatch(/^M [\d.]+ [\d.]+ C /);
  });
});

describe("helpers", () => {
  it("truncates with an ellipsis only when needed", () => {
    expect(truncateLabel("short", 10)).toBe("short");
    expect(truncateLabel("abcdefghij", 6)).toBe("abcde…");
  });

  it("draws a cubic curve from the right edge to the left edge", () => {
    const n = { id: "", kind: "symbol", label: "", title: "", width: 100, height: 20 } as const;
    expect(edgePath({ ...n, x: 0, y: 0 }, { ...n, x: 300, y: 100 })).toBe(
      "M 100 10 C 200 10, 200 110, 300 110",
    );
  });

  it("accepts only http(s) urls", () => {
    expect(isHttpUrl("https://github.com/o/r/pull/1")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });
});
