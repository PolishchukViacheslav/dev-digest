/**
 * Pure, line-based parsers for the repo's own manifests (no YAML/TOML dependency, nothing is
 * evaluated). Every parser is total: bad input gives an empty or `null` result, never a throw.
 * Names are returned byte-sorted and de-duplicated unless the doc says otherwise.
 */
import { MAX_README_CHARS } from '../constants.js';

/** UTF-8 byte order (== code point order), independent of locale and of UTF-16 surrogates. */
export function byteCompare(a: string, b: string): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x === y) continue;
    if (x >= 0xd800 && y >= 0xd800) {
      x += x >= 0xe000 ? -0x800 : 0x2000;
      y += y >= 0xe000 ? -0x800 : 0x2000;
    }
    return x < y ? -1 : 1;
  }
  return a.length < b.length ? -1 : 1;
}

export function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(byteCompare);
}

// ---------------------------------------------------------------------------
// package.json
// ---------------------------------------------------------------------------

export interface PackageJsonFacts {
  /** Script name → command text (untrusted, uncut), byte-sorted by name. */
  scripts: Array<{ name: string; command: string }>;
  /** `dependencies` + `devDependencies` names. */
  dependencies: string[];
}

/** `null` when the text is not a JSON object. */
export function parsePackageJson(text: string): PackageJsonFacts | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const pkg = parsed as Record<string, unknown>;
  const scripts: Array<{ name: string; command: string }> = [];
  const rawScripts = pkg.scripts;
  if (typeof rawScripts === 'object' && rawScripts !== null && !Array.isArray(rawScripts)) {
    for (const [name, command] of Object.entries(rawScripts)) {
      if (typeof command === 'string' && command.trim().length > 0) {
        scripts.push({ name, command: command.trim() });
      }
    }
  }
  scripts.sort((a, b) => byteCompare(a.name, b.name));
  const names: string[] = [];
  for (const key of ['dependencies', 'devDependencies'] as const) {
    const block = pkg[key];
    if (typeof block === 'object' && block !== null && !Array.isArray(block)) {
      names.push(...Object.keys(block));
    }
  }
  return { scripts, dependencies: sortedUnique(names) };
}

// ---------------------------------------------------------------------------
// go.mod / requirements.txt / pyproject.toml
// ---------------------------------------------------------------------------

/** Module paths of `require` directives (single-line and block form). */
export function parseGoMod(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    if (inBlock) {
      if (line.startsWith(')')) {
        inBlock = false;
        continue;
      }
      const m = /^(\S+)\s+\S+/.exec(line);
      if (m) out.push(m[1]!);
      continue;
    }
    if (/^require\s*\(\s*$/.test(line)) {
      inBlock = true;
      continue;
    }
    const single = /^require\s+(\S+)\s+\S+/.exec(line);
    if (single) out.push(single[1]!);
  }
  return sortedUnique(out);
}

const PY_NAME = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/;

/** Requirement names; skips comments, options (`-r`, `-e`) and URL / VCS lines. */
export function parseRequirements(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-') || /^[a-z+]+:\/\//i.test(line)) continue;
    const m = PY_NAME.exec(line);
    if (m) out.push(m[1]!);
  }
  return sortedUnique(out);
}

/**
 * Dependency names from `[project] dependencies = [...]` and the keys of
 * `[tool.poetry.dependencies]` (without `python`). Line-based: no TOML parser, other tables ignored.
 */
export function parsePyproject(text: string): string[] {
  const out: string[] = [];
  let section = '';
  let inArray = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!inArray) {
      const header = /^\[([^\]]+)\]\s*(#.*)?$/.exec(line);
      if (header) {
        section = header[1]!.trim();
        continue;
      }
    }
    if (section === 'project') {
      let body = line;
      if (!inArray) {
        const start = /^dependencies\s*=\s*\[(.*)$/.exec(line);
        if (!start) continue;
        inArray = true;
        body = start[1]!;
      }
      for (const q of body.matchAll(/"([^"]*)"|'([^']*)'/g)) {
        const m = PY_NAME.exec(q[1] ?? q[2] ?? '');
        if (m) out.push(m[1]!);
      }
      // A `]` inside a quoted extra (`"pkg[extra]"`) does not close the array.
      if (body.replace(/"[^"]*"|'[^']*'/g, '').includes(']')) inArray = false;
    } else if (section === 'tool.poetry.dependencies') {
      const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line);
      if (m && m[1]!.toLowerCase() !== 'python') out.push(m[1]!);
    }
  }
  return sortedUnique(out);
}

// ---------------------------------------------------------------------------
// Compose / Makefile / README
// ---------------------------------------------------------------------------

/**
 * Service names under the top-level `services:` key, in file order. A scan, not a YAML parse:
 * the indent of the first child line defines the service level; nothing is interpolated.
 */
export function parseComposeServices(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^services:\s*(#.*)?$/.test(l));
  if (start === -1) return [];
  const names: string[] = [];
  let indent: number | null = null;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const lead = /^ */.exec(line)![0].length;
    if (lead === 0) break;
    indent ??= lead;
    if (lead !== indent) continue;
    const m = /^\s+["']?([A-Za-z0-9][A-Za-z0-9_.-]*)["']?\s*:/.exec(line);
    if (m && !names.includes(m[1]!)) names.push(m[1]!);
  }
  return names;
}

/** Explicit rule targets in file order; skips `.PHONY`-style special targets, pattern rules and variables. */
export function parseMakefileTargets(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || /^\s/.test(line) || line.startsWith('#')) continue;
    const m = /^([^:=#$]+?)\s*:(?![:=])/.exec(line);
    if (!m) continue;
    for (const token of m[1]!.trim().split(/\s+/)) {
      if (/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(token) && !out.includes(token)) out.push(token);
    }
  }
  return out;
}

/** README text from the start up to the second level-1 or level-2 heading (code fences respected). */
export function readmeFirstSection(text: string): string | null {
  const out: string[] = [];
  let headings = 0;
  let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence && /^#{1,2}\s/.test(line)) {
      headings += 1;
      if (headings === 2) break;
    }
    out.push(line);
  }
  const section = out.join('\n').trim().slice(0, MAX_README_CHARS);
  return section.length > 0 ? section : null;
}
