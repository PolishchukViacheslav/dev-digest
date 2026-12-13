/**
 * Onboarding tour — deterministic facts (pure). The shapes the model input is built from, and the
 * derivations that order and cap index data. Nothing here reads the index or the clone; the same
 * rows in any order give the same facts. Paths sort in UTF-8 byte order, never by locale.
 */
import {
  MAX_CHAINS,
  MAX_COMMAND_CHARS,
  MAX_CRONS,
  MAX_DIRS,
  MAX_ENDPOINTS,
  MAX_PACKAGE_DIRS,
  MAX_PACKAGES,
  MAX_RANKED_FILES,
  MAX_SCRIPT_ENTRIES,
  MAX_SIGNATURE_CHARS,
  MAX_SIGNATURES,
  PRIORITY_SCRIPT_NAMES,
} from '../constants.js';
import { byteCompare, sortedUnique } from './manifests.js';

export { byteCompare } from './manifests.js';

/** The repo root as a directory. */
export const ROOT_DIR = '.';

export type IndexStatusFact = 'full' | 'partial' | 'degraded' | 'failed';

export interface RankedFileFact {
  path: string;
  rank: number;
  signatures: string[];
}

export interface LocatedValue {
  value: string;
  file: string;
}

export interface CountFact {
  path: string;
  files: number;
}

export interface ManifestFact {
  path: string;
  /** File name: `package.json`, `go.mod`, … */
  kind: string;
  packageManager: string | null;
  language: string;
  /** Byte-sorted, capped. `null` = "dependencies not read" (a format with no reader); never `[]` for those. */
  dependencies: string[] | null;
}

export interface ScriptFact {
  dir: string;
  name: string;
  command: string;
}

export interface ComposeFact {
  dir: string;
  file: string;
  services: string[];
}

export interface MakefileFact {
  dir: string;
  file: string;
  targets: string[];
}

export interface LockfileFact {
  path: string;
  manager: string;
}

export interface RunFacts {
  scripts: ScriptFact[];
  compose: ComposeFact[];
  makefiles: MakefileFact[];
  envExamples: string[];
  lockfiles: LockfileFact[];
}

export interface OnboardingFacts {
  repo: {
    fullName: string;
    defaultBranch: string;
    indexedSha: string | null;
    indexStatus: IndexStatusFact;
    filesIndexed: number;
  };
  clonePresent: boolean;
  rankedFiles: RankedFileFact[];
  chains: string[][];
  /** Distinct files of `chains`, in chain order (OG-AC7). */
  criticalRows: string[];
  endpoints: LocatedValue[];
  crons: LocatedValue[];
  structure: { dirs: CountFact[]; packages: CountFact[] };
  manifests: ManifestFact[];
  run: RunFacts;
  readme: string | null;
  factsMs: number;
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

export function joinPath(dir: string, name: string): string {
  return dir === ROOT_DIR ? name : `${dir}/${name}`;
}

/** Directory order: root first, then byte order. */
export function compareDirs(a: string, b: string): number {
  if (a === b) return 0;
  if (a === ROOT_DIR) return -1;
  if (b === ROOT_DIR) return 1;
  return byteCompare(a, b);
}

// ---------------------------------------------------------------------------
// OG-AC6 — reading path
// ---------------------------------------------------------------------------

const TEST_SEGMENTS = new Set(['test', 'tests', '__tests__']);
const FIXTURE_SEGMENTS = new Set(['fixtures', '__fixtures__']);
const MIGRATION_SEGMENTS = new Set(['migrations', 'migration']);
const CONFIG_EXTENSIONS = /\.(json|ya?ml|toml|ini|lock)$/i;
const CONFIG_NAMES = [
  /\.config\.[cm]?[jt]sx?$/i,
  /^\.?(eslintrc|prettierrc|babelrc|stylelintrc)(\..+)?$/i,
  /^(jest|vitest|vite|webpack|rollup|tailwind|postcss|next|babel|eslint|prettier)\.config\./i,
];
const TEST_NAMES = [/\.(test|spec)\.[^/]+$/i, /_test\.(go|py|rb)$/i, /(^|\/)test_[^/]+\.py$/i];

/** Why a path is not reading material, or `null` when it can be read. */
export function exclusionClass(
  path: string,
): 'test' | 'config' | 'declaration' | 'migration' | 'fixture' | 'generated' | null {
  const segments = path.split('/');
  const base = segments[segments.length - 1] ?? path;
  const dirs = segments.slice(0, -1);
  if (/\.d\.[cm]?ts$/i.test(base)) return 'declaration';
  if (/\.generated\./i.test(base) || dirs.includes('__generated__')) return 'generated';
  if (dirs.some((d) => FIXTURE_SEGMENTS.has(d))) return 'fixture';
  if (dirs.some((d) => MIGRATION_SEGMENTS.has(d))) return 'migration';
  if (dirs.some((d) => TEST_SEGMENTS.has(d)) || TEST_NAMES.some((r) => r.test(path))) return 'test';
  if (CONFIG_EXTENSIONS.test(base) || CONFIG_NAMES.some((r) => r.test(base))) return 'config';
  return null;
}

/** Ranked files for the tour: junk excluded, rank desc then path byte order, ≤ 15. */
export function selectReadingPath(
  rows: ReadonlyArray<{ path: string; rank: number }>,
): Array<{ path: string; rank: number }> {
  return rows
    .filter((r) => exclusionClass(r.path) === null)
    .map((r) => ({ path: r.path, rank: r.rank }))
    .sort((a, b) => b.rank - a.rank || byteCompare(a.path, b.path))
    .slice(0, MAX_RANKED_FILES);
}

/** Exported signatures by start line then name, ≤ 5, each ≤ 120 chars. */
export function selectSignatures(
  symbols: ReadonlyArray<{
    name: string;
    exported: boolean;
    startLine: number;
    signature: string | null;
  }>,
): string[] {
  return symbols
    .filter((s) => s.exported && s.signature && s.signature.trim().length > 0)
    .sort((a, b) => a.startLine - b.startLine || byteCompare(a.name, b.name))
    .slice(0, MAX_SIGNATURES)
    .map((s) => s.signature!.trim().replace(/\s+/g, ' ').slice(0, MAX_SIGNATURE_CHARS));
}

// ---------------------------------------------------------------------------
// OG-AC7 — chains and critical rows
// ---------------------------------------------------------------------------

export function deriveChains(allChains: ReadonlyArray<readonly string[]>): {
  chains: string[][];
  criticalRows: string[];
} {
  const chains = allChains.slice(0, MAX_CHAINS).map((c) => [...c]);
  const seen = new Set<string>();
  const criticalRows: string[] = [];
  for (const chain of chains) {
    for (const file of chain) {
      if (seen.has(file)) continue;
      seen.add(file);
      criticalRows.push(file);
    }
  }
  return { chains, criticalRows };
}

// ---------------------------------------------------------------------------
// S7 — endpoints and crons
// ---------------------------------------------------------------------------

/**
 * Values inside a file are byte-sorted and de-duplicated; files go by rank desc then path;
 * then the cap applies. Row order of the input does not matter.
 */
export function orderLocatedValues(
  rows: ReadonlyArray<{ file: string; values: readonly string[] }>,
  rankOf: ReadonlyMap<string, number>,
  cap: number,
): LocatedValue[] {
  const files = rows
    .filter((r) => r.values.length > 0)
    .sort(
      (a, b) =>
        (rankOf.get(b.file) ?? 0) - (rankOf.get(a.file) ?? 0) || byteCompare(a.file, b.file),
    );
  const out: LocatedValue[] = [];
  for (const row of files) {
    for (const value of sortedUnique(row.values)) {
      if (out.length >= cap) return out;
      out.push({ value, file: row.file });
    }
  }
  return out;
}

export function selectEndpointsAndCrons(
  rows: ReadonlyArray<{ file: string; endpoints: readonly string[]; crons: readonly string[] }>,
  rankOf: ReadonlyMap<string, number>,
): { endpoints: LocatedValue[]; crons: LocatedValue[] } {
  return {
    endpoints: orderLocatedValues(
      rows.map((r) => ({ file: r.file, values: r.endpoints })),
      rankOf,
      MAX_ENDPOINTS,
    ),
    crons: orderLocatedValues(
      rows.map((r) => ({ file: r.file, values: r.crons })),
      rankOf,
      MAX_CRONS,
    ),
  };
}

// ---------------------------------------------------------------------------
// S4 — structure, and package directories
// ---------------------------------------------------------------------------

/** Every ancestor directory (any depth) of every indexed file, with the count of files below it. */
export function ancestorDirCounts(paths: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const segments = path.split('/').slice(0, -1);
    for (let i = 1; i <= segments.length; i += 1) {
      const dir = segments.slice(0, i).join('/');
      counts.set(dir, (counts.get(dir) ?? 0) + 1);
    }
  }
  return counts;
}

function byCountThenPath(a: CountFact, b: CountFact): number {
  return b.files - a.files || byteCompare(a.path, b.path);
}

/** Directories to probe for a manifest: root first, then most indexed files, ties by byte order. */
export function candidateDirs(paths: readonly string[], limit: number): string[] {
  const counts = ancestorDirCounts(paths);
  const rest = [...counts]
    .map(([path, files]) => ({ path, files }))
    .sort(byCountThenPath)
    .slice(0, Math.max(0, limit - 1))
    .map((d) => d.path);
  return [ROOT_DIR, ...rest];
}

/**
 * Package directories to scan, ≤ 10: the root always comes first (its manifests, Compose file,
 * Makefile and README are facts even when it holds no manifest), then manifest-holding directories
 * with the most indexed files, ties by byte order. Depth does not matter.
 */
export function selectPackageDirs(
  manifestDirs: Iterable<string>,
  paths: readonly string[],
): string[] {
  const counts = ancestorDirCounts(paths);
  const others = [...new Set(manifestDirs)]
    .filter((d) => d !== ROOT_DIR)
    .map((d) => ({ path: d, files: counts.get(d) ?? 0 }))
    .sort(byCountThenPath)
    .slice(0, MAX_PACKAGE_DIRS - 1)
    .map((d) => d.path);
  return [ROOT_DIR, ...others];
}

/** Top-level directories (by indexed-file count) and the package directories with their counts. */
export function buildStructure(
  paths: readonly string[],
  packageDirs: readonly string[],
): { dirs: CountFact[]; packages: CountFact[] } {
  const top = new Map<string, number>();
  for (const path of paths) {
    const i = path.indexOf('/');
    if (i <= 0) continue;
    const dir = path.slice(0, i);
    top.set(dir, (top.get(dir) ?? 0) + 1);
  }
  const dirs = [...top]
    .map(([path, files]) => ({ path, files }))
    .sort(byCountThenPath)
    .slice(0, MAX_DIRS);
  const counts = ancestorDirCounts(paths);
  const packages = [...new Set(packageDirs)]
    .map((path) => ({ path, files: path === ROOT_DIR ? paths.length : (counts.get(path) ?? 0) }))
    .sort(byCountThenPath)
    .slice(0, MAX_PACKAGES);
  return { dirs, packages };
}

// ---------------------------------------------------------------------------
// S8 — scripts
// ---------------------------------------------------------------------------

/**
 * ≤ 20 script entries. Pass 1: the priority names from each package directory in byte order.
 * Pass 2: the remaining slots in (dir, name) byte order. The result is sorted by (dir, name).
 * Command text is cut to 200 chars.
 */
export function selectScripts(all: readonly ScriptFact[]): ScriptFact[] {
  const sorted = [...all].sort((a, b) => compareDirs(a.dir, b.dir) || byteCompare(a.name, b.name));
  const chosen = new Set<ScriptFact>();
  const dirs = [...new Set(sorted.map((s) => s.dir))];
  for (const dir of dirs) {
    for (const name of PRIORITY_SCRIPT_NAMES) {
      if (chosen.size >= MAX_SCRIPT_ENTRIES) break;
      const hit = sorted.find((s) => s.dir === dir && s.name === name);
      if (hit) chosen.add(hit);
    }
  }
  for (const s of sorted) {
    if (chosen.size >= MAX_SCRIPT_ENTRIES) break;
    chosen.add(s);
  }
  return sorted
    .filter((s) => chosen.has(s))
    .map((s) => ({ ...s, command: s.command.slice(0, MAX_COMMAND_CHARS) }));
}

// ---------------------------------------------------------------------------
// S3 — language from a manifest kind
// ---------------------------------------------------------------------------

const LANGUAGE_BY_KIND: Record<string, string> = {
  'package.json': 'JavaScript',
  'pyproject.toml': 'Python',
  'requirements.txt': 'Python',
  'go.mod': 'Go',
  'Cargo.toml': 'Rust',
  'pom.xml': 'Java',
  'build.gradle': 'Java',
  Gemfile: 'Ruby',
  'composer.json': 'PHP',
};

export function languageFor(kind: string, dependencies: readonly string[] | null): string {
  if (kind === 'package.json' && dependencies?.includes('typescript')) return 'TypeScript';
  return LANGUAGE_BY_KIND[kind] ?? 'unknown';
}
