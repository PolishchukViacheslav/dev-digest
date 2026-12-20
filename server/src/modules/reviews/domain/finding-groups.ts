import type { Conflict, ConflictTake, Severity } from '@devdigest/shared';
import { sameSpot, similarSubstance } from '../../_shared/finding-similarity.js';

/**
 * Cross-agent finding groups for a multi-agent run (MAR-AC16, MAR-AC17). Pure and deterministic:
 * the same input gives the same groups, nothing is stored and no original is mutated.
 *
 * Two findings are linked when they sit on the same spot and have similar substance; groups are
 * the connected components of that relation (A~B and B~C put A, B and C in one group, even when A
 * and C alone would not match).
 */

/** The fields of a persisted finding the grouping reads. `run_id` attributes it to an agent run. */
export interface GroupFinding {
  id: string;
  run_id: string;
  severity: Severity;
  category: string;
  title: string;
  file: string;
  start_line: number;
  end_line: number;
}

/** One agent run of the multi-run: the roster takes are built from (not only agents that flagged). */
export interface RosterRun {
  run_id: string;
  agent_id: string;
  agent_name: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
}

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

const lastLine = (f: GroupFinding): number => (f.end_line >= f.start_line ? f.end_line : f.start_line);

/** Total order: file, start line, id. */
const byPosition = (a: GroupFinding, b: GroupFinding): number =>
  a.file < b.file ? -1 : a.file > b.file ? 1 : a.start_line - b.start_line || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Union-find over indexes with path compression. */
function makeUnionFind(size: number) {
  const parent = Array.from({ length: size }, (_, i) => i);
  const find = (i: number): number => {
    let root = i;
    for (;;) {
      const p = parent[root];
      if (p === undefined || p === root) break;
      root = p;
    }
    let cur = i;
    while (cur !== root) {
      const next = parent[cur] ?? root;
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    // The smaller index becomes the root: the representative is the earliest in the sorted order.
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  return { find, union };
}

function bySeverityThenPosition(a: GroupFinding, b: GroupFinding): number {
  return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || byPosition(a, b);
}

function takeFor(run: RosterRun, members: GroupFinding[]): ConflictTake {
  const own = members.filter((m) => m.run_id === run.run_id);
  const best = [...own].sort(bySeverityThenPosition)[0];
  if (best) {
    return {
      agent_id: run.agent_id,
      persona: run.agent_name,
      verdict: best.severity,
      note: best.title,
      finding_ids: own.map((m) => m.id),
    };
  }
  return {
    agent_id: run.agent_id,
    persona: run.agent_name,
    // A finished agent that did not flag; anything else has no result to compare.
    verdict: run.status === 'done' ? 'ignored' : 'no_result',
    note: '',
    finding_ids: [],
  };
}

/**
 * Group `findings` across the roster. One take per roster run, in roster order. `divergent` is false
 * only when every agent with a result flagged the group with one severity.
 */
export function groupFindings(findings: readonly GroupFinding[], roster: readonly RosterRun[]): Conflict[] {
  const rosterIds = new Set(roster.map((r) => r.run_id));
  const sorted = findings.filter((f) => rosterIds.has(f.run_id)).sort(byPosition);
  const { find, union } = makeUnionFind(sorted.length);

  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i];
    if (!a) continue;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j];
      if (!b) continue;
      // Sorted by file: once the file changes no later finding can share a spot with `a`.
      if (b.file !== a.file) break;
      if (sameSpot(a, b) && similarSubstance(a, b)) union(i, j);
    }
  }

  const members = new Map<number, GroupFinding[]>();
  sorted.forEach((f, i) => {
    const root = find(i);
    const list = members.get(root);
    if (list) list.push(f);
    else members.set(root, [f]);
  });

  // Roots are the smallest index of each group, so iterating them in order keeps the sort order.
  return [...members.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, group]): Conflict => {
      const takes = roster.map((run) => takeFor(run, group));
      const withResult = takes.filter((t) => t.verdict !== 'no_result');
      const severities = new Set(withResult.map((t) => t.verdict));
      const divergent = severities.has('ignored') || severities.size > 1;
      const head = [...group].sort(bySeverityThenPosition)[0];
      return {
        file: group[0]?.file ?? '',
        line: Math.min(...group.map((m) => m.start_line)),
        end_line: Math.max(...group.map(lastLine)),
        title: head?.title ?? '',
        takes,
        divergent,
      };
    });
}
