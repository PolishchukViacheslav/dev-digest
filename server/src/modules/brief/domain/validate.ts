import type { BlastRadiusResponse, ReviewFocusItem, Risk } from '@devdigest/shared';
import type { BriefAnswer } from './answer.js';
import {
  EXPLANATION_MAX_CHARS,
  MAX_FOCUS,
  MAX_RANGES_PER_FILE,
  MAX_RISKS,
  REASON_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TITLE_MAX_CHARS,
} from './answer.js';

/** New-side line range of one hunk, inclusive. */
export interface LineRange {
  start: number;
  end: number;
}

export interface ValidatePrFile {
  path: string;
  /** New-side ranges in diff order; only the first MAX_RANGES_PER_FILE count (same set the prompt shows). */
  ranges: LineRange[];
}

export interface ValidateFacts {
  prFiles: ValidatePrFile[];
  blast: BlastRadiusResponse | null;
}

export interface ValidatedAnswer {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  droppedRisks: number;
  droppedFocus: number;
}

export interface NormalisedPath {
  path: string;
  /** Raw line part without the colon (`12` or `12-20`), or null. */
  linePart: string | null;
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** Steps 1–5 of the path normalisation; null when the path can match nothing. */
export function normalisePath(raw: string): NormalisedPath | null {
  let p = raw.trim().replace(/^[`'"]+|[`'"]+$/g, '').trim();
  p = p.replace(/\\/g, '/');
  if (p.startsWith('./')) p = p.slice(2);
  else if (p.startsWith('/')) p = p.slice(1);
  let linePart: string | null = null;
  const m = /:(\d+(?:-\d+)?)$/.exec(p);
  if (m) {
    linePart = m[1] ?? null;
    p = p.slice(0, m.index);
  }
  if (p === '' || p.split('/').includes('..')) return null;
  return { path: p, linePart };
}

/** A line part is valid when n >= 1 and (for a span) m >= n. */
function validLinePart(part: string | null): string | null {
  if (part === null) return null;
  const [a, b] = part.split('-');
  const n = Number(a);
  if (!Number.isInteger(n) || n < 1) return null;
  if (b !== undefined) {
    const mm = Number(b);
    if (!Number.isInteger(mm) || mm < n) return null;
  }
  return part;
}

/**
 * Pure validation of a schema-valid answer: normalises paths, checks lines against the capped
 * range set, applies the caps. Throws when the summary is empty after normalising.
 */
export function validateAnswer(answer: BriefAnswer, facts: ValidateFacts): ValidatedAnswer {
  const prRanges = new Map<string, LineRange[]>();
  for (const f of facts.prFiles) {
    if (!prRanges.has(f.path)) prRanges.set(f.path, f.ranges.slice(0, MAX_RANGES_PER_FILE));
  }
  const known = new Set<string>(prRanges.keys());
  const callerLocations = new Set<string>();
  if (facts.blast) {
    for (const s of facts.blast.changed_symbols) known.add(s.file);
    for (const d of facts.blast.downstream) {
      known.add(d.file);
      for (const c of d.callers) {
        known.add(c.file);
        callerLocations.add(`${c.file}\u0000${c.line}`);
      }
    }
  }

  const resolve = (raw: string): NormalisedPath | null => {
    const n = normalisePath(raw);
    if (!n) return null;
    if (known.has(n.path)) return n;
    if (n.path.startsWith('a/') || n.path.startsWith('b/')) {
      const stripped = n.path.slice(2);
      if (stripped !== '' && known.has(stripped)) return { path: stripped, linePart: n.linePart };
    }
    return null;
  };

  const summary = clip(collapse(answer.summary), SUMMARY_MAX_CHARS);
  if (summary === '') throw new Error('brief answer has an empty summary');

  // Risks
  const risks: Array<Risk & { order: number }> = [];
  let droppedRisks = 0;
  answer.risks.forEach((r, order) => {
    const title = collapse(r.title);
    const refs: string[] = [];
    const seen = new Set<string>();
    for (const raw of r.file_refs) {
      const hit = resolve(raw);
      if (!hit) continue;
      const lp = validLinePart(hit.linePart);
      const ref = lp ? `${hit.path}:${lp}` : hit.path;
      if (seen.has(ref)) continue;
      seen.add(ref);
      refs.push(ref);
    }
    if (title === '' || refs.length === 0) {
      droppedRisks++;
      return;
    }
    risks.push({
      kind: collapse(r.kind),
      title: clip(title, TITLE_MAX_CHARS),
      explanation: clip(collapse(r.explanation), EXPLANATION_MAX_CHARS),
      severity: r.severity,
      file_refs: refs,
      order,
    });
  });
  risks.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.order - b.order);
  droppedRisks += Math.max(0, risks.length - MAX_RISKS);
  const keptRisks: Risk[] = risks.slice(0, MAX_RISKS).map(({ order: _order, ...risk }) => risk);

  // Review focus
  const focus: ReviewFocusItem[] = [];
  const seenFocus = new Set<string>();
  let droppedFocus = 0;
  for (const item of answer.review_focus) {
    const hit = resolve(item.file);
    const reason = collapse(item.reason);
    const line = item.line;
    const ranges = hit ? prRanges.get(hit.path) : undefined;
    const inRange = !!ranges && ranges.some((r) => line >= r.start && line <= r.end);
    const atCaller = !!hit && callerLocations.has(`${hit.path}\u0000${line}`);
    if (!hit || reason === '' || !Number.isInteger(line) || line < 1 || !(inRange || atCaller)) {
      droppedFocus++;
      continue;
    }
    const key = `${hit.path}\u0000${line}`;
    if (seenFocus.has(key)) {
      droppedFocus++;
      continue;
    }
    seenFocus.add(key);
    focus.push({ file: hit.path, line, reason: clip(reason, REASON_MAX_CHARS) });
  }
  droppedFocus += Math.max(0, focus.length - MAX_FOCUS);

  return { summary, risks: keptRisks, review_focus: focus.slice(0, MAX_FOCUS), droppedRisks, droppedFocus };
}
