import type { BlastRadiusResponse } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { GRAPH } from "./constants";

/** GitHub link to `file:line` at the indexed commit; null when the repo or the sha is unknown. */
export function callerHref(
  repoFullName: string | null,
  sha: string | null,
  caller: { file: string; line: number },
): string | null {
  if (!repoFullName || !sha) return null;
  return githubBlobUrl(repoFullName, sha, caller.file, caller.line);
}

/** Changed symbols nobody calls (not present in `downstream`), in input order, without duplicates. */
export function symbolsWithoutCallers(
  data: Pick<BlastRadiusResponse, "changed_symbols" | "downstream">,
): string[] {
  const called = new Set(data.downstream.map((d) => d.symbol));
  return [...new Set(data.changed_symbols.map((c) => c.name))].filter((name) => !called.has(name));
}

const CALLABLE_KINDS = new Set(["function", "method"]);

/** Identity of a symbol across `changed_symbols` and `downstream` (name + declaring file). */
export function symbolKey(s: { symbol: string; file: string } | { name: string; file: string }): string {
  return `${"symbol" in s ? s.symbol : s.name}\u0000${s.file}`;
}

/** Keys of changed symbols whose kind is function-like (rendered as `name()`). */
export function callableSymbolKeys(data: Pick<BlastRadiusResponse, "changed_symbols">): Set<string> {
  return new Set(data.changed_symbols.filter((c) => CALLABLE_KINDS.has(c.kind)).map(symbolKey));
}

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Truncated text drawn in the node. */
  label: string;
  /** Full text for the `<title>` tooltip. */
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphEdge {
  id: string;
  d: string;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Cut `text` to `max` characters, ending in an ellipsis when it was shortened. */
export function truncateLabel(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1))}…`;
}

/** Cubic curve from the right edge of `from` to the left edge of `to`, horizontal tangents. */
export function edgePath(from: GraphNode, to: GraphNode): string {
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = to.x;
  const y2 = to.y + to.height / 2;
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

interface Draft {
  id: string;
  kind: GraphNodeKind;
  text: string;
  title: string;
}

/**
 * Three-column layout: changed symbols that have callers → unique callers (name + file) →
 * unique endpoints, then crons. Every column keeps server order; columns are vertically centred
 * and the height grows with the longest one. Edges: symbol→caller, caller→endpoint/cron.
 */
export function layoutGraph(data: Pick<BlastRadiusResponse, "downstream">): GraphLayout {
  const { width, pad, nodeWidth, nodeHeight, rowGap, charWidth, labelPad } = GRAPH;
  const maxChars = Math.floor((nodeWidth - labelPad * 2) / charWidth);

  const symbols = new Map<string, Draft>();
  const callers = new Map<string, Draft>();
  const targets = new Map<string, Draft>();
  const crons = new Map<string, Draft>();
  const links: Array<[string, string]> = [];

  for (const entry of data.downstream) {
    if (entry.callers.length === 0) continue;
    const symId = `s:${symbolKey(entry)}`;
    symbols.set(symId, {
      id: symId,
      kind: "symbol",
      text: `${entry.symbol}()`,
      title: `${entry.symbol} — ${entry.file}`,
    });
    for (const caller of entry.callers) {
      const callerId = `c:${caller.name}\u0000${caller.file}`;
      if (!callers.has(callerId))
        callers.set(callerId, {
          id: callerId,
          kind: "caller",
          text: caller.name,
          title: `${caller.name} — ${caller.file}:${caller.line}`,
        });
      links.push([symId, callerId]);
      for (const endpoint of caller.endpoints) {
        const id = `e:${endpoint}`;
        if (!targets.has(id)) targets.set(id, { id, kind: "endpoint", text: endpoint, title: endpoint });
        links.push([callerId, id]);
      }
      for (const cron of caller.crons) {
        const id = `k:${cron}`;
        if (!crons.has(id)) crons.set(id, { id, kind: "cron", text: cron, title: cron });
        links.push([callerId, id]);
      }
    }
  }

  const columns: Draft[][] = [
    [...symbols.values()],
    [...callers.values()],
    [...targets.values(), ...crons.values()],
  ];
  const longest = Math.max(...columns.map((c) => c.length));
  if (longest === 0) return { width, height: 0, nodes: [], edges: [] };

  const height = pad * 2 + longest * nodeHeight + (longest - 1) * rowGap;
  const xs = [pad, (width - nodeWidth) / 2, width - pad - nodeWidth];
  const byId = new Map<string, GraphNode>();
  const nodes: GraphNode[] = [];
  columns.forEach((column, col) => {
    const span = column.length * nodeHeight + Math.max(0, column.length - 1) * rowGap;
    const top = (height - span) / 2;
    column.forEach((draft, i) => {
      const node: GraphNode = {
        id: draft.id,
        kind: draft.kind,
        label: truncateLabel(draft.text, maxChars),
        title: draft.title,
        x: xs[col] ?? pad,
        y: top + i * (nodeHeight + rowGap),
        width: nodeWidth,
        height: nodeHeight,
      };
      byId.set(node.id, node);
      nodes.push(node);
    });
  });

  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  for (const [from, to] of links) {
    const id = `${from}>${to}`;
    const a = byId.get(from);
    const b = byId.get(to);
    if (seen.has(id) || !a || !b) continue;
    seen.add(id);
    edges.push({ id, d: edgePath(a, b) });
  }
  return { width, height, nodes, edges };
}

/** Only http(s) URLs may become links (server data must not produce `javascript:` hrefs). */
export function isHttpUrl(url: string | null): url is string {
  return url != null && /^https?:\/\//i.test(url);
}

/** `YYYY-MM-DD` part of an ISO timestamp. */
export function isoDay(iso: string): string {
  return iso.slice(0, 10);
}
