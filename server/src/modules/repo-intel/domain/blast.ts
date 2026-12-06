/**
 * Blast radius — pure rules (onion R1: only constants, types, shared kernel).
 * `RepoIntelService` loads rows through the repository and feeds them here.
 */
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../constants.js';
import type { BlastCallerRow, BlastChangedSymbol, DegradedReason } from '../types.js';

export interface DeclSymbolRow {
  path: string;
  name: string;
  kind: string;
  line: number | null;
}
export interface ResolvedCaller {
  fromPath: string;
  toSymbol: string;
  line: number;
  rank: number;
}
export interface ImportEdge {
  fromFile: string;
  toFile: string;
}
export interface FileFact {
  filePath: string;
  endpoints: string[];
  crons: string[];
}
export type FactsByFile = Record<string, { endpoints: string[]; crons: string[] }>;

/** Which blast path to take for an index state. */
export type BlastPlan =
  | { kind: 'fallback'; reason: DegradedReason }
  | { kind: 'persistent'; partial: boolean };

export interface BlastStateInput {
  flagEnabled: boolean;
  state: { status: string; degradedReason?: DegradedReason } | null;
  changedFileCount: number;
}

/** State -> degraded/reason decision (flag, missing state, non-usable status, empty diff). */
export function planBlast({ flagEnabled, state, changedFileCount }: BlastStateInput): BlastPlan {
  if (!flagEnabled) return { kind: 'fallback', reason: 'flag_off' };
  if (!state) return { kind: 'fallback', reason: 'no_data' };
  if (state.status !== 'full' && state.status !== 'partial') {
    return { kind: 'fallback', reason: state.degradedReason ?? 'index_failed' };
  }
  if (changedFileCount === 0) return { kind: 'fallback', reason: 'no_data' };
  return { kind: 'persistent', partial: state.status === 'partial' };
}

/**
 * Changed symbols = declared in a changed file. Skips the qualified
 * `Class.method` dual-emit (the bare form already covers the name).
 */
export function pickChangedSymbols(rows: DeclSymbolRow[]): {
  changedSymbols: BlastChangedSymbol[];
  names: string[];
} {
  const changedSymbols: BlastChangedSymbol[] = [];
  const names = new Set<string>();
  const seen = new Set<string>();
  for (const s of rows) {
    if (s.name.includes('.')) continue;
    const key = `${s.name}:${s.path}`;
    if (!seen.has(key)) {
      seen.add(key);
      changedSymbols.push({ file: s.path, name: s.name, kind: s.kind });
    }
    names.add(s.name);
  }
  return { changedSymbols, names: [...names] };
}

/** Enclosing top-level (bare-name) symbol for a line, from persistent rows. */
export function enclosingFromRows(rows: DeclSymbolRow[], line: number): string | null {
  const hit = rows
    .filter((s) => !s.name.includes('.') && (s.line ?? 0) <= line)
    .sort((a, b) => (b.line ?? 0) - (a.line ?? 0))[0];
  return hit?.name ?? null;
}

/** Label + dedup resolved callers (file|enclosing|via) and sort by rank desc. */
export function labelCallers(
  callerRows: ResolvedCaller[],
  symsByFile: Map<string, DeclSymbolRow[]>,
): BlastCallerRow[] {
  const all: BlastCallerRow[] = [];
  const seen = new Set<string>();
  for (const c of callerRows) {
    const enclosing =
      enclosingFromRows(symsByFile.get(c.fromPath) ?? [], c.line) ??
      c.fromPath.split('/').pop() ??
      c.fromPath;
    const key = `${c.fromPath}|${enclosing}|${c.toSymbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push({ file: c.fromPath, symbol: enclosing, viaSymbol: c.toSymbol, line: c.line, rank: c.rank });
  }
  return all.sort((a, b) => b.rank - a.rank);
}

/**
 * Cap PER changed symbol (a low-ranked symbol must not lose all its callers).
 * Expects rows already sorted by rank desc; keeps the first `max` per viaSymbol.
 */
export function capPerSymbol(
  rows: BlastCallerRow[],
  max: number = MAX_CALLERS_PER_SYMBOL,
): BlastCallerRow[] {
  const perSymbol = new Map<string, number>();
  return rows.filter((c) => {
    const n = perSymbol.get(c.viaSymbol) ?? 0;
    if (n >= max) return false;
    perSymbol.set(c.viaSymbol, n + 1);
    return true;
  });
}

/** Reach state: per origin caller file, every file reached so far; plus the current frontier. */
export interface Reach {
  reached: Map<string, Set<string>>;
  /** file -> origins that arrived at it in the last hop. */
  frontier: Map<string, Set<string>>;
}

/** Hop 1: each kept caller file reaches itself. */
export function initReach(keptFiles: string[]): Reach {
  const files = [...new Set(keptFiles)];
  return {
    reached: new Map(files.map((f) => [f, new Set([f])])),
    frontier: new Map(files.map((f) => [f, new Set([f])])),
  };
}

/** True while another BFS hop should be queried (hop 1 = the caller file itself). */
export function shouldExpand(hop: number, reach: Reach): boolean {
  return hop < BFS_DEPTH && reach.frontier.size > 0;
}

/**
 * One BFS step backwards over import edges (`toFile` is in the frontier,
 * `fromFile` is its importer). Mutates `reach.reached`, replaces `reach.frontier`.
 */
export function expandReach(reach: Reach, edges: ImportEdge[]): void {
  const next = new Map<string, Set<string>>();
  for (const e of edges) {
    for (const origin of reach.frontier.get(e.toFile) ?? []) {
      const seen = reach.reached.get(origin);
      if (!seen || seen.has(e.fromFile)) continue;
      seen.add(e.fromFile);
      const o = next.get(e.fromFile);
      if (o) o.add(origin);
      else next.set(e.fromFile, new Set([origin]));
    }
  }
  reach.frontier = next;
}

/** Every file reached from any caller file (input of the single facts read). */
export function allReachedFiles(reached: Map<string, Set<string>>): string[] {
  const all = new Set<string>();
  for (const set of reached.values()) for (const f of set) all.add(f);
  return [...all];
}

/** Union file facts per caller file, plus the flat endpoint union. */
export function unionFacts(
  reached: Map<string, Set<string>>,
  facts: FileFact[],
): { factsByFile: FactsByFile; impactedEndpoints: string[] } {
  const factsOf = new Map(facts.map((f) => [f.filePath, f]));
  const endpoints = new Set<string>();
  const factsByFile: FactsByFile = {};
  for (const [callerFile, files] of reached) {
    const eps = new Set<string>();
    const crons = new Set<string>();
    for (const f of files) {
      const fact = factsOf.get(f);
      if (!fact) continue;
      for (const e of fact.endpoints) eps.add(e);
      for (const c of fact.crons) crons.add(c);
    }
    factsByFile[callerFile] = { endpoints: [...eps], crons: [...crons] };
    for (const e of eps) endpoints.add(e);
  }
  return { factsByFile, impactedEndpoints: [...endpoints] };
}
