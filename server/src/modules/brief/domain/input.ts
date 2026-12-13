import {
  BriefInputKind,
  SmartDiffRole,
  type BlastCaller,
  type BlastDownstreamEntry,
  type BlastRadiusResponse,
  type BriefInput,
  type BriefInputStatus,
  type ChatMessage,
} from '@devdigest/shared';
import { estimateTokens, wrapUntrusted } from '../../../platform/prompt.js';
import { BUDGET_TOKENS, DESCRIPTION_MAX, DOC_MAX_CHARS, MAX_FILES, MAX_ISSUES } from '../constants.js';
import { byteCompare, selectDocuments, type AgentDocumentPaths } from './documents.js';
import { BRIEF_SYSTEM, safeLabel } from './prompt.js';
import { cappedRanges, type LineRange } from './ranges.js';

// ---- Facts the service hands in (all plain data; order of arrays is irrelevant) ----

export interface BriefFileFact {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
  /** Unified patch: only its `@@` headers are read, the body never reaches the model. */
  patch: string | null;
}

export interface BriefIntentFact {
  summary: string;
  inScope: string[];
  outOfScope: string[];
  confidence: string;
  /** The intent was classified at an older head SHA. */
  stale: boolean;
}

export type BriefDocText = { content: string } | { skipped: string };

export interface BriefDocsFact {
  agents: AgentDocumentPaths[];
  /** Read result per path; a listed path without an entry counts as "not found". */
  texts: ReadonlyMap<string, BriefDocText>;
  /** Why no document could be read at all (for example the clone is missing); null otherwise. */
  unavailable: string | null;
}

export interface BriefFacts {
  pr: {
    number: number;
    title: string;
    baseRef: string;
    headRef: string;
    headSha: string;
    /** Total changed files reported by GitHub (may exceed the known files). */
    filesCount: number;
    additions: number;
    deletions: number;
  };
  files: BriefFileFact[];
  intent: BriefIntentFact | null;
  blast: BlastRadiusResponse | null;
  /** Why blast is null (read error); null when it simply was not asked for. */
  blastUnavailable: string | null;
  description: string | null;
  issues: { ref: string; status: string }[];
  docs: BriefDocsFact;
}

export type TrimStep = 'T1' | 'T2' | 'T3' | 'T4' | 'T5';

export interface BriefModelInput {
  messages: ChatMessage[];
  estTokens: number;
  /** Trim steps applied, in the order they were first applied. */
  trimSteps: TrimStep[];
  /** One entry per input kind, in enum order. */
  inputs: BriefInput[];
  /** Still over budget after every step (the service answers 422 without a model request). */
  overBudget: boolean;
}

// ---- Preparation: sort once, deterministic ----

interface PreparedFile extends BriefFileFact {
  ranges: LineRange[];
  lines: number;
}

interface PreparedDoc {
  path: string;
  content: string;
  cut: boolean;
}

interface Prepared {
  facts: BriefFacts;
  files: PreparedFile[];
  /** Files known beyond MAX_FILES are not listed. */
  knownFiles: number;
  docs: PreparedDoc[];
  skippedDocs: string[];
  downstream: BlastDownstreamEntry[];
  /** T2 removal order over `downstream[].callers[]`. */
  callerRemoval: BlastCaller[];
  totalCallers: number;
  /** T5 removal order. */
  fileRemoval: PreparedFile[];
  description: { text: string; cut: boolean } | null;
  issues: { ref: string; status: string }[];
}

const ROLE_ORDER = SmartDiffRole.options;
const roleIndex = (r: SmartDiffRole): number => ROLE_ORDER.indexOf(r);

function prepareFiles(files: BriefFileFact[]): PreparedFile[] {
  const all = files.map((f) => ({ ...f, ranges: cappedRanges(f.patch), lines: f.additions + f.deletions }));
  all.sort(
    (a, b) => roleIndex(a.role) - roleIndex(b.role) || b.lines - a.lines || byteCompare(a.path, b.path),
  );
  return all;
}

function prepare(facts: BriefFacts): Prepared {
  const allFiles = prepareFiles(facts.files);
  const files = allFiles.slice(0, MAX_FILES);

  const skippedDocs: string[] = [];
  const docs: PreparedDoc[] = [];
  for (const path of selectDocuments(facts.docs.agents)) {
    const text = facts.docs.texts.get(path);
    if (text && 'content' in text) {
      const cut = text.content.length > DOC_MAX_CHARS;
      docs.push({ path, content: cut ? text.content.slice(0, DOC_MAX_CHARS) : text.content, cut });
    } else {
      skippedDocs.push(`${path} (${text ? text.skipped : 'not found'})`);
    }
  }

  const sortCallers = (a: BlastCaller & { rank: number }, b: BlastCaller & { rank: number }) =>
    b.rank - a.rank || byteCompare(a.file, b.file) || a.line - b.line || byteCompare(a.name, b.name);
  const downstream = (facts.blast?.downstream ?? [])
    .map((d) => ({ ...d, callers: [...d.callers].sort(sortCallers) }))
    .sort((a, b) => b.rank - a.rank || byteCompare(a.symbol, b.symbol) || byteCompare(a.file, b.file));
  // lowest rank first; ties: later path first, then higher line, then later name
  const callerRemoval = downstream
    .flatMap((d) => d.callers)
    .sort((a, b) => a.rank - b.rank || byteCompare(b.file, a.file) || b.line - a.line || byteCompare(b.name, a.name));

  const removalOf = (role: SmartDiffRole) =>
    files
      .filter((f) => f.role === role)
      .sort((a, b) => a.lines - b.lines || byteCompare(b.path, a.path));
  const fileRemoval = [...removalOf('wiring'), ...removalOf('core')];

  const body = facts.description && facts.description.trim().length > 0 ? facts.description : null;
  const description = body
    ? body.length > DESCRIPTION_MAX
      ? { text: body.slice(0, DESCRIPTION_MAX), cut: true }
      : { text: body, cut: false }
    : null;

  const issues = [...facts.issues]
    .sort((a, b) => byteCompare(a.ref, b.ref) || byteCompare(a.status, b.status))
    .slice(0, MAX_ISSUES);

  return {
    facts,
    files,
    knownFiles: allFiles.length,
    docs,
    skippedDocs,
    downstream,
    callerRemoval,
    totalCallers: callerRemoval.length,
    fileRemoval,
    description,
    issues,
  };
}

// ---- Trim state ----

type DescriptionMode = { kind: 'full' } | { kind: 'cut'; keep: number } | { kind: 'removed' };

interface TrimState {
  docsDropped: number;
  callersDropped: number;
  collapsed: SmartDiffRole[];
  description: DescriptionMode;
  filesDropped: number;
}

const COLLAPSE_ORDER: SmartDiffRole[] = ['boilerplate', 'docs', 'tests'];
const TRUNCATED = '\n[truncated]';

// ---- Inputs / data notes ----

const PRECEDENCE: BriefInputStatus[] = ['missing', 'degraded', 'stale', 'truncated', 'used'];

function combine(reasons: { status: BriefInputStatus; detail: string }[]): { status: BriefInputStatus; detail: string | null } {
  const status = PRECEDENCE.find((s) => reasons.some((r) => r.status === s)) ?? 'used';
  return { status, detail: reasons.length > 0 ? reasons.map((r) => r.detail).join('; ') : null };
}

function computeInputs(p: Prepared, s: TrimState): BriefInput[] {
  const { facts } = p;
  const byKind: Record<BriefInputKind, { status: BriefInputStatus; detail: string | null }> = {
    intent: combine(
      facts.intent === null
        ? [{ status: 'missing', detail: 'no intent record' }]
        : facts.intent.stale
          ? [{ status: 'stale', detail: 'classified at an older commit' }]
          : [],
    ),
    blast: combine(blastReasons(p, s)),
    diff_stats: combine(diffReasons(p, s)),
    pr_description: combine(descriptionReasons(p, s)),
    linked_issue: combine(
      p.issues.length === 0 ? [{ status: 'missing', detail: 'no linked issues' }] : [],
    ),
    specs: combine(specReasons(p, s)),
  };
  return BriefInputKind.options.map((kind) => ({ kind, ...byKind[kind] }));
}

type Reason = { status: BriefInputStatus; detail: string };

function blastReasons(p: Prepared, s: TrimState): Reason[] {
  const { blast, blastUnavailable } = p.facts;
  if (!blast) return [{ status: 'missing', detail: blastUnavailable ?? 'not available' }];
  const out: Reason[] = [];
  if (blast.degraded) out.push({ status: 'degraded', detail: blast.reason ?? 'degraded' });
  if (s.callersDropped > 0) {
    out.push({
      status: 'truncated',
      detail: `${p.totalCallers - s.callersDropped} of ${p.totalCallers} callers (budget)`,
    });
  }
  return out;
}

function diffReasons(p: Prepared, s: TrimState): Reason[] {
  const out: Reason[] = [];
  if (p.files.length === 0) return [{ status: 'missing', detail: 'no changed files known' }];
  if (p.files.length < p.facts.pr.filesCount) {
    out.push({ status: 'truncated', detail: `${p.files.length} of ${p.facts.pr.filesCount} files` });
  }
  if (s.collapsed.length > 0) {
    out.push({ status: 'truncated', detail: `${s.collapsed.join(', ')} files condensed (budget)` });
  }
  if (s.filesDropped > 0) {
    out.push({ status: 'truncated', detail: `${s.filesDropped} file rows omitted (budget)` });
  }
  return out;
}

function descriptionReasons(p: Prepared, s: TrimState): Reason[] {
  if (!p.description) return [{ status: 'missing', detail: 'empty description' }];
  const out: Reason[] = [];
  if (p.description.cut) out.push({ status: 'truncated', detail: `cut to ${DESCRIPTION_MAX} chars` });
  if (s.description.kind === 'cut') {
    out.push({ status: 'truncated', detail: `cut to ${s.description.keep} chars (budget)` });
  } else if (s.description.kind === 'removed') {
    out.push({ status: 'truncated', detail: 'removed (budget)' });
  }
  return out;
}

function specReasons(p: Prepared, s: TrimState): Reason[] {
  const kept = p.docs.length - s.docsDropped;
  if (p.docs.length === 0) {
    const detail =
      p.facts.docs.unavailable ??
      (p.skippedDocs.length > 0 ? `skipped: ${p.skippedDocs.join(', ')}` : 'no documents attached');
    return [{ status: 'missing', detail }];
  }
  const out: Reason[] = [];
  if (p.skippedDocs.length > 0) out.push({ status: 'degraded', detail: `skipped: ${p.skippedDocs.join(', ')}` });
  const cut = p.docs.slice(0, kept).filter((d) => d.cut).length;
  if (cut > 0) out.push({ status: 'truncated', detail: `${cut} documents cut to ${DOC_MAX_CHARS} chars` });
  if (s.docsDropped > 0) {
    out.push({ status: 'truncated', detail: `${kept} of ${p.docs.length} documents (budget)` });
  }
  return out;
}

// ---- Rendering ----

const fmtRange = (r: LineRange): string => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`);

function renderFiles(p: Prepared, s: TrimState): string | null {
  const dropped = new Set(p.fileRemoval.slice(0, s.filesDropped));
  const lines: string[] = [];
  for (const role of ROLE_ORDER) {
    const group = p.files.filter((f) => f.role === role);
    if (group.length === 0) continue;
    if (s.collapsed.includes(role)) {
      const add = group.reduce((n, f) => n + f.additions, 0);
      const del = group.reduce((n, f) => n + f.deletions, 0);
      lines.push(`- ${role}: ${group.length} files, +${add} −${del}`);
      continue;
    }
    for (const f of group) {
      if (dropped.has(f)) continue;
      const ranges = f.ranges.length > 0 ? f.ranges.map(fmtRange).join(', ') : 'none';
      lines.push(`- ${f.path} | ${f.role} | +${f.additions} −${f.deletions} | new-side lines: ${ranges}`);
    }
  }
  if (s.filesDropped > 0) lines.push(`+${s.filesDropped} more files`);
  return lines.length > 0 ? lines.join('\n') : null;
}

function renderBlast(p: Prepared, s: TrimState): string | null {
  const blast = p.facts.blast;
  if (!blast) return null;
  const removed = new Set(p.callerRemoval.slice(0, s.callersDropped));
  const lines = [
    `summary: ${blast.summary}`,
    `counts: ${blast.counts.symbols} symbols, ${blast.counts.callers} callers, ${blast.counts.endpoints} endpoints, ${blast.counts.crons} crons`,
    `degraded: ${blast.degraded ? (blast.reason ?? 'yes') : 'no'}`,
    `indexed_sha: ${blast.indexed_sha ?? 'none'}`,
  ];
  const symbols = [...blast.changed_symbols].sort(
    (a, b) => byteCompare(a.file, b.file) || byteCompare(a.name, b.name) || byteCompare(a.kind, b.kind),
  );
  if (symbols.length > 0) {
    lines.push('changed symbols:');
    for (const sym of symbols) lines.push(`- ${sym.name} (${sym.kind}) in ${sym.file}`);
  }
  for (const d of p.downstream) {
    const endpoints = [...d.endpoints_affected].sort(byteCompare).join(', ') || 'none';
    const crons = [...d.crons_affected].sort(byteCompare).join(', ') || 'none';
    lines.push(`downstream of ${d.symbol} (${d.file}); endpoints: ${endpoints}; crons: ${crons}`);
    for (const c of d.callers) {
      if (removed.has(c)) continue;
      lines.push(`- caller ${c.name} at ${c.file}:${c.line} (rank ${c.rank})`);
    }
  }
  return lines.join('\n');
}

function renderIntent(i: BriefIntentFact): string {
  const list = (items: string[]) => (items.length > 0 ? items.map((x) => `- ${x}`).join('\n') : '- none');
  return [
    `summary: ${i.summary}`,
    `confidence: ${i.confidence}`,
    `stale: ${i.stale ? 'yes (classified at an older commit)' : 'no'}`,
    'in scope:',
    list(i.inScope),
    'out of scope:',
    list(i.outOfScope),
  ].join('\n');
}

function renderDescription(p: Prepared, s: TrimState): string | null {
  if (!p.description || s.description.kind === 'removed') return null;
  if (s.description.kind === 'cut') return p.description.text.slice(0, s.description.keep) + TRUNCATED;
  return p.description.cut ? p.description.text + TRUNCATED : p.description.text;
}

function render(p: Prepared, s: TrimState): { messages: ChatMessage[]; inputs: BriefInput[]; chars: number } {
  const { pr } = p.facts;
  const inputs = computeInputs(p, s);
  const parts: string[] = [];

  parts.push(
    `## PR header\n${wrapUntrusted(
      'pr-header',
      [
        `title: ${pr.title}`,
        `number: ${pr.number}`,
        `branches: ${pr.baseRef} <- ${pr.headRef}`,
        `head sha: ${pr.headSha}`,
        `files: ${p.knownFiles} known of ${pr.filesCount}`,
        `changes: +${pr.additions} −${pr.deletions}`,
      ].join('\n'),
    )}`,
  );

  const notes = inputs.filter((i) => i.status !== 'used');
  if (notes.length > 0) {
    const text = notes.map((i) => `- ${i.kind}: ${i.status}${i.detail ? ` — ${i.detail}` : ''}`).join('\n');
    parts.push(`## Data notes\n${wrapUntrusted('data-notes', text)}`);
  }
  if (p.facts.intent) parts.push(`## Intent\n${wrapUntrusted('intent', renderIntent(p.facts.intent))}`);
  const files = renderFiles(p, s);
  if (files) parts.push(`## Changed files\n${wrapUntrusted('changed-files', files)}`);
  const blast = renderBlast(p, s);
  if (blast) parts.push(`## Blast radius\n${wrapUntrusted('blast-radius', blast)}`);
  const description = renderDescription(p, s);
  if (description) parts.push(`## PR description\n${wrapUntrusted('pr-description', description)}`);
  if (p.issues.length > 0) {
    const text = p.issues.map((i) => `- ${i.ref} (${i.status})`).join('\n');
    parts.push(`## Linked issues\n${wrapUntrusted('linked-issues', text)}`);
  }
  const docs = p.docs.slice(0, p.docs.length - s.docsDropped);
  if (docs.length > 0) {
    const blocks = docs.map((d) => wrapUntrusted(safeLabel(d.path), d.cut ? d.content + TRUNCATED : d.content));
    parts.push(`## Attached documents\n${blocks.join('\n\n')}`);
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: BRIEF_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
  return { messages, inputs, chars: messages.reduce((n, m) => n + m.content.length, 0) };
}

// ---- Public entry ----

/**
 * Assemble sections S1-S9 and trim to the budget in the fixed order T1 -> T5, re-rendering
 * after every step. Pure and order-independent: shuffled facts give byte-identical messages.
 */
export function buildBriefInput(facts: BriefFacts): BriefModelInput {
  const p = prepare(facts);
  const limitChars = BUDGET_TOKENS * 4;
  const steps: TrimStep[] = [];
  const note = (step: TrimStep) => {
    if (!steps.includes(step)) steps.push(step);
  };

  let state: TrimState = {
    docsDropped: 0,
    callersDropped: 0,
    collapsed: [],
    description: { kind: 'full' },
    filesDropped: 0,
  };
  let cur = render(p, state);
  const over = () => cur.chars > limitChars;
  const apply = (step: TrimStep, next: TrimState) => {
    state = next;
    note(step);
    cur = render(p, state);
  };

  // T1: whole documents, the last one first
  while (over() && state.docsDropped < p.docs.length) {
    apply('T1', { ...state, docsDropped: state.docsDropped + 1 });
  }
  // T2: blast callers one at a time
  while (over() && state.callersDropped < p.callerRemoval.length) {
    apply('T2', { ...state, callersDropped: state.callersDropped + 1 });
  }
  // T3: condense the file rows of one role per step
  for (const role of COLLAPSE_ORDER) {
    if (!over()) break;
    if (!p.files.some((f) => f.role === role)) continue;
    apply('T3', { ...state, collapsed: [...state.collapsed, role] });
  }
  // T4: cut the description to the room left, or remove it
  if (over() && p.description) {
    const empty = render(p, { ...state, description: { kind: 'cut', keep: 0 } });
    if (empty.chars > limitChars) {
      apply('T4', { ...state, description: { kind: 'removed' } });
    } else {
      let keep = limitChars - empty.chars;
      let next: TrimState = { ...state, description: { kind: 'cut', keep } };
      let r = render(p, next);
      while (r.chars > limitChars && keep > 0) {
        keep = Math.max(0, keep - (r.chars - limitChars));
        next = { ...state, description: { kind: 'cut', keep } };
        r = render(p, next);
      }
      apply('T4', next);
    }
  }
  // T5: remaining file rows (wiring first, then core), fewest changed lines first
  while (over() && state.filesDropped < p.fileRemoval.length) {
    apply('T5', { ...state, filesDropped: state.filesDropped + 1 });
  }

  return {
    messages: cur.messages,
    estTokens: estimateTokens(cur.messages.map((m) => m.content).join('')),
    trimSteps: steps,
    inputs: cur.inputs,
    overBudget: over(),
  };
}
