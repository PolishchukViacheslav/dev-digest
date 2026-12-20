import { deltaPts } from './metrics.js';
import type { CaseStatus, ExpectationLike, MetricsLike } from './types.js';

export type DiffOp = { op: 'equal' | 'add' | 'remove'; text: string };

/** LCS line diff (ported from upstream prompt-diff.ts). */
export function diffLines(a: string, b: string): DiffOp[] {
  const x = a.split('\n');
  const y = b.split('\n');
  const m = x.length;
  const n = y.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) {
      out.push({ op: 'equal', text: x[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ op: 'remove', text: x[i]! });
      i++;
    } else {
      out.push({ op: 'add', text: y[j]! });
      j++;
    }
  }
  while (i < m) out.push({ op: 'remove', text: x[i++]! });
  while (j < n) out.push({ op: 'add', text: y[j++]! });
  return out;
}

export interface CompareRunLike {
  status: string;
  metrics: MetricsLike | null;
  cost_usd: number | null;
  duration_ms: number | null;
  dataset_version: string;
  cases: { id: string; name: string; expectation: ExpectationLike; fingerprint: string }[];
  results: { case_id: string; case_name: string; status: CaseStatus }[];
  config: {
    provider: string;
    model: string;
    strategy: string;
    system_prompt: string;
    skills: { id: string; name: string; version: number }[];
  };
}

function pair<T>(base: T, head: T): [T, T] | null {
  return base === head ? null : [base, head];
}

function subtract(head: number | null, base: number | null): number | null {
  return head === null || base === null ? null : head - base;
}

export function compareRuns(base: CompareRunLike, head: CompareRunLike) {
  const bm = base.metrics;
  const hm = head.metrics;
  const duration = subtract(head.duration_ms, base.duration_ms);

  const baseCases = new Map(base.cases.map((c) => [c.id, c]));
  const headCases = new Map(head.cases.map((c) => [c.id, c]));
  const changed = head.cases.filter((h) => {
    const b = baseCases.get(h.id);
    return (
      b !== undefined &&
      (b.fingerprint !== h.fingerprint ||
        b.expectation.type !== h.expectation.type ||
        b.expectation.file !== h.expectation.file ||
        b.expectation.start_line !== h.expectation.start_line ||
        b.expectation.end_line !== h.expectation.end_line)
    );
  });

  const baseResults = new Map(base.results.map((r) => [r.case_id, r]));
  const transitions = head.results.flatMap((h) => {
    const b = baseResults.get(h.case_id);
    return b !== undefined && b.status !== h.status
      ? [{ case_id: h.case_id, case_name: h.case_name, base: b.status, head: h.status }]
      : [];
  });

  const baseSkills = new Map(base.config.skills.map((s) => [s.id, s]));
  const headSkills = new Map(head.config.skills.map((s) => [s.id, s]));

  return {
    delta: {
      recall: bm && hm ? deltaPts(hm.recall, bm.recall) : null,
      precision: bm && hm ? deltaPts(hm.precision, bm.precision) : null,
      citation_pass_rate: bm && hm ? deltaPts(hm.citation_pass_rate, bm.citation_pass_rate) : null,
      cost_usd: subtract(head.cost_usd, base.cost_usd),
      duration_ms: duration === null ? null : Math.round(duration),
    },
    same_dataset: base.dataset_version === head.dataset_version,
    dataset_diff: {
      added: head.cases.filter((c) => !baseCases.has(c.id)).map((c) => c.name),
      removed: base.cases.filter((c) => !headCases.has(c.id)).map((c) => c.name),
      changed: changed.map((c) => c.name),
    },
    transitions,
    config_diff: {
      provider: pair(base.config.provider, head.config.provider),
      model: pair(base.config.model, head.config.model),
      strategy: pair(base.config.strategy, head.config.strategy),
      skills: {
        added: head.config.skills.filter((s) => !baseSkills.has(s.id)).map((s) => s.name),
        removed: base.config.skills.filter((s) => !headSkills.has(s.id)).map((s) => s.name),
        version_changed: head.config.skills.flatMap((s) => {
          const b = baseSkills.get(s.id);
          return b !== undefined && b.version !== s.version ? [{ name: s.name, base: b.version, head: s.version }] : [];
        }),
      },
      system_prompt: diffLines(base.config.system_prompt, head.config.system_prompt),
    },
  };
}
