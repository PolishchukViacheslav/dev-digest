/**
 * Project Context domain: path rules, glob matching, doc type, list building,
 * used-by counting, run path resolution, token budget and the run-log line.
 * Pure functions on structural inputs (R1) — no I/O, no DB, no Container.
 */
import path from 'node:path';
import picomatch from 'picomatch';
import {
  MAX_DOC_PATH_CHARS,
  MAX_LISTED_PROJECT_DOCS,
  type InheritedDoc,
  type ProjectDocList,
  type ProjectDocStatus,
  type ProjectDocType,
  type SpecRead,
} from '@devdigest/shared';
import { estimateTokens } from '../../platform/prompt.js';
import { DOC_TYPE_ROOTS, EXCLUDED_DOC_DIRS, TRUNCATION_MARKER } from './constants.js';

const EXCLUDED = new Set<string>(EXCLUDED_DOC_DIRS);
const ROOTS = new Set<string>(DOC_TYPE_ROOTS);

/** True for a repo-relative path that cannot escape the clone: no NUL, `\`, `/` prefix, `..` or empty segment. */
export function isSafeRelPath(rel: string): boolean {
  if (typeof rel !== 'string') return false;
  if (rel.length < 1 || rel.length > MAX_DOC_PATH_CHARS) return false;
  if (rel.includes('\0') || rel.includes('\\') || rel.startsWith('/')) return false;
  return rel.split('/').every((seg) => seg !== '' && seg !== '..');
}

// Compiled matchers per pattern; patterns come from config so the set is tiny.
const matchers = new Map<string, (rel: string) => boolean>();

function matcherFor(pattern: string): (rel: string) => boolean {
  let m = matchers.get(pattern);
  if (!m) {
    // Case-sensitive on every OS (path.matchesGlob is not, on macOS); no dot-dirs.
    m = picomatch(pattern, { nocase: false, dot: false });
    matchers.set(pattern, m);
  }
  return m;
}

/** Safe path, `.md` suffix (case-sensitive), no excluded-dir segment, and matches the glob. */
export function matchesDocPattern(rel: string, pattern: string): boolean {
  if (!isSafeRelPath(rel)) return false;
  if (!rel.endsWith('.md')) return false;
  const dirs = rel.split('/').slice(0, -1);
  if (dirs.some((d) => EXCLUDED.has(d))) return false;
  return matcherFor(pattern)(rel);
}

/** Deepest of specs / docs / insights among the folders of the path, else `other`. */
export function docTypeOf(rel: string): ProjectDocType {
  const dirs = path.posix.dirname(rel).split('/');
  for (let i = dirs.length - 1; i >= 0; i--) {
    const d = dirs[i] as string;
    if (ROOTS.has(d)) return d as ProjectDocType;
  }
  return 'other';
}

export interface DocInput {
  path: string;
  status: ProjectDocStatus;
  /** Estimated tokens of the decoded text; `null` unless the document is readable. */
  tokens: number | null;
}

/** First `MAX_LISTED_PROJECT_DOCS` documents in path order, with the full total. */
export function buildDocList(input: {
  repoId: string;
  pattern: string;
  cloned: boolean;
  /** Full number of matching files; defaults to docs.length. */
  total?: number;
  /** The file walk stopped early, so the list is incomplete whatever the counts say. */
  walkTruncated?: boolean;
  docs: readonly DocInput[];
  usedBy?: ReadonlyMap<string, number>;
}): ProjectDocList {
  const sorted = [...input.docs].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const listed = sorted.slice(0, MAX_LISTED_PROJECT_DOCS);
  const total = Math.max(input.total ?? sorted.length, sorted.length);
  const docs = listed.map((d) => ({
    path: d.path,
    type: docTypeOf(d.path),
    tokens: d.status === 'ok' ? d.tokens : null,
    status: d.status,
    used_by: input.usedBy?.get(d.path) ?? 0,
  }));
  return {
    repo_id: input.repoId,
    pattern: input.pattern,
    cloned: input.cloned,
    total_files: total,
    total_tokens: docs.reduce((sum, d) => sum + (d.tokens ?? 0), 0),
    truncated: total > docs.length || input.walkTruncated === true,
    docs,
  };
}

export interface UsageSnapshot {
  agents: readonly { id: string; paths: readonly string[] }[];
  skills: readonly { id: string; enabled: boolean; paths: readonly string[] }[];
  links: readonly { agentId: string; skillId: string }[];
}

/**
 * Distinct agents per path, directly or through an enabled linked skill.
 * Agents count whatever their own `enabled`; disabled skills never count.
 */
export function countUsedBy(snapshot: UsageSnapshot): Map<string, number> {
  const users = new Map<string, Set<string>>();
  const add = (p: string, agentId: string): void => {
    let set = users.get(p);
    if (!set) users.set(p, (set = new Set()));
    set.add(agentId);
  };
  for (const a of snapshot.agents) for (const p of a.paths) add(p, a.id);
  const enabledSkills = new Map(snapshot.skills.filter((s) => s.enabled).map((s) => [s.id, s]));
  for (const link of snapshot.links) {
    const skill = enabledSkills.get(link.skillId);
    if (skill) for (const p of skill.paths) add(p, link.agentId);
  }
  return new Map([...users].map(([p, set]) => [p, set.size]));
}

export type PathSource = { kind: 'agent' } | { kind: 'skill'; skillId: string; skillName: string };

export interface LinkedSkill {
  id: string;
  name: string;
  enabled: boolean;
  paths: readonly string[];
}

/** Agent paths first, then enabled skills in the given (agent) order; first occurrence of a path wins. */
export function resolveRunPaths(
  agentPaths: readonly string[],
  linkedSkills: readonly LinkedSkill[],
): { path: string; source: PathSource }[] {
  const seen = new Set<string>();
  const out: { path: string; source: PathSource }[] = [];
  const push = (p: string, source: PathSource): void => {
    if (seen.has(p)) return;
    seen.add(p);
    out.push({ path: p, source });
  };
  for (const p of agentPaths) push(p, { kind: 'agent' });
  for (const s of linkedSkills) {
    if (!s.enabled) continue;
    for (const p of s.paths) push(p, { kind: 'skill', skillId: s.id, skillName: s.name });
  }
  return out;
}

/** Documents an agent receives through skills (not already attached directly). */
export function inheritedDocs(
  agentPaths: readonly string[],
  linkedSkills: readonly LinkedSkill[],
): InheritedDoc[] {
  const out: InheritedDoc[] = [];
  for (const e of resolveRunPaths(agentPaths, linkedSkills)) {
    if (e.source.kind === 'skill') {
      out.push({ path: e.path, skill_id: e.source.skillId, skill_name: e.source.skillName });
    }
  }
  return out;
}

export type ReadStatus = 'ok' | 'missing' | ProjectDocStatus;

export interface BudgetRead {
  path: string;
  status: ReadStatus;
  content: string | null;
}

export interface BudgetResult {
  injected: { path: string; content: string }[];
  specsRead: SpecRead[];
}

/**
 * Include documents in order up to `budget` estimated tokens. The document that
 * crosses the limit is cut and ends with TRUNCATION_MARKER; the marker is counted
 * inside the budget and the entry's tokens are measured on the injected text.
 * Later documents are `over_budget`. Skipped reads pass through with tokens 0.
 */
export function applyBudget(reads: readonly BudgetRead[], budget: number): BudgetResult {
  const injected: BudgetResult['injected'] = [];
  const specsRead: SpecRead[] = [];
  let remaining = budget;
  for (const r of reads) {
    if (r.status === 'missing') {
      specsRead.push({ path: r.path, tokens: 0, status: 'skipped_missing' });
      continue;
    }
    if (r.status !== 'ok' || r.content === null) {
      specsRead.push({ path: r.path, tokens: 0, status: 'unreadable' });
      continue;
    }
    const full = estimateTokens(r.content);
    if (full <= remaining) {
      injected.push({ path: r.path, content: r.content });
      specsRead.push({ path: r.path, tokens: full, status: 'used' });
      remaining -= full;
      continue;
    }
    // ceil(len / 4) <= remaining  <=>  len <= remaining * 4
    let keep = remaining * 4 - TRUNCATION_MARKER.length;
    if (keep > 0) {
      const code = r.content.charCodeAt(keep - 1);
      if (code >= 0xd800 && code <= 0xdbff) keep -= 1; // do not split a surrogate pair
    }
    if (remaining <= 0 || keep <= 0) {
      specsRead.push({ path: r.path, tokens: 0, status: 'over_budget' });
      continue;
    }
    const text = r.content.slice(0, keep) + TRUNCATION_MARKER;
    const tokens = estimateTokens(text);
    injected.push({ path: r.path, content: text });
    specsRead.push({ path: r.path, tokens, status: 'truncated' });
    remaining -= tokens;
  }
  return { injected, specsRead };
}

/** `project context: N injected, ≈T tokens; skipped: <path> (<status>), …` */
export function formatRunLogLine(specsRead: readonly SpecRead[]): string {
  const injected = specsRead.filter((s) => s.status === 'used' || s.status === 'truncated');
  const skipped = specsRead.filter((s) => s.status !== 'used' && s.status !== 'truncated');
  const tokens = injected.reduce((sum, s) => sum + s.tokens, 0);
  const head = `project context: ${injected.length} injected, ≈${tokens} tokens`;
  return skipped.length === 0
    ? head
    : `${head}; skipped: ${skipped.map((s) => `${s.path} (${s.status})`).join(', ')}`;
}
