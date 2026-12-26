import type { CiArtifactMemory } from '@devdigest/shared';
import { CiMemoryEntry } from '@devdigest/shared';
import { estimateTokens } from '@devdigest/reviewer-core';

/**
 * Memory selection for CI runs (CI-AC14, decision Q10). Reads the lines of
 * `.devdigest/memory.jsonl`, keeps the valid `CiMemoryEntry` lines (the schema
 * only admits scope `repo` or `global`, so a `team` line is skipped like any
 * malformed line), ranks them by overlap with the changed paths and the diff's
 * identifiers, then confidence, then recency, and keeps at most 10 entries
 * whose prompt text totals at most 2,000 tokens.
 *
 * Memory content is derived from findings and user text, so it is UNTRUSTED.
 * reviewer-core's `assemblePrompt` puts the whole `## Relevant memory` section
 * inside ONE `wrapUntrusted('memory', …)` fence (the fence the diff and PR body
 * get, with any closing tag in the content escaped), which the injection guard
 * in the system prompt tells the model to treat as data. Entries are therefore
 * handed over as plain `[scope/kind] content` lines, like local runs; fencing
 * each entry again would nest fences whose closing tags the outer fence escapes.
 */

export const MEMORY_MAX_ENTRIES = 10;
export const MEMORY_MAX_TOKENS = 2000;
/** `CiArtifactMemory.text` limit in the result artifact. */
export const MEMORY_ARTIFACT_TEXT_MAX = 500;

export interface RankMemoryInput {
  /** The changed paths from the diff (file paths that were added/modified/deleted). */
  changedPaths: string[];
  /** Identifiers from added lines (function names, class names, etc. from the diff). */
  addedIdentifiers: string[];
  /** Content of .devdigest/memory.jsonl (or empty string if file is missing). */
  memoryJsonl: string;
}

export interface MemorySelection {
  /** Selected entries as listed in the artifact's `memory_pulled` (text ≤ 500 chars). */
  pulled: CiArtifactMemory[];
  /** The same entries, in the same order, as `[scope/kind] content` lines for the prompt's (fenced) memory section. */
  promptEntries: string[];
  /** Valid entries (scope repo or global) found in the file — the "m" of "memory: n of m entries". */
  available: number;
  /** Non-empty lines skipped because they were not JSON or failed the `CiMemoryEntry` schema. */
  skipped: number;
}

function extractPaths(text: string): string[] {
  // Simple path extraction from text: look for patterns that look like file paths
  const pathPattern = /(?:^|\s|\/|\.)([\w./\-]+(?:\/[\w.\-]+)+)(?:\s|$|:|,|\.)/g;
  const paths: string[] = [];
  let match;
  while ((match = pathPattern.exec(text)) !== null) {
    if (match[1]) paths.push(match[1]);
  }
  return paths;
}

function extractIdentifiers(text: string): string[] {
  // Extract identifiers (camelCase, snake_case, PascalCase words)
  const identPattern = /(?:^|[\s./({\[\-])([\w]+)(?=[\s./(}\]\-,;:=]|$)/g;
  const idents: Set<string> = new Set();
  let match;
  while ((match = identPattern.exec(text)) !== null) {
    const ident = match[1];
    if (ident) {
      // Filter out very short or common words
      if (ident.length > 2 && !/^(the|and|or|is|it|be|to|of|in|on|at|by|for|from|as|if|no|so|up|we|he|me)$/i.test(ident)) {
        idents.add(ident.toLowerCase());
      }
    }
  }
  return Array.from(idents);
}

/**
 * Overlap score between a memory entry and the diff: 0.3 per changed path the
 * entry mentions, 0.1 per added identifier it mentions, clamped to [0, 1].
 * Matching is case-insensitive on both sides.
 */
function calculateOverlap(entry: CiMemoryEntry, changedPaths: string[], addedIdentifiers: string[]): number {
  const entryText = entry.content.toLowerCase();
  const entryPaths = extractPaths(entryText);
  const entryIdents = extractIdentifiers(entryText);

  let overlap = 0;
  for (const changed of changedPaths) {
    const p = changed.toLowerCase();
    if (entryPaths.some((ep) => ep.includes(p) || p.includes(ep))) overlap += 0.3;
  }
  for (const ident of addedIdentifiers) {
    if (entryIdents.includes(ident.toLowerCase())) overlap += 0.1;
  }
  return Math.min(1, overlap);
}

function updatedAtMs(entry: CiMemoryEntry): number {
  const ms = new Date(entry.updated_at).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * One memory entry as it enters the prompt: scope and kind (schema enums) plus the content. The
 * line lands inside reviewer-core's untrusted memory fence, never in a trusted section.
 */
export function memoryPromptEntry(entry: CiMemoryEntry): string {
  return `[${entry.scope}/${entry.kind}] ${entry.content}`;
}

/**
 * Select the memory entries for one CI run.
 * Order: overlap (desc), confidence (desc, null as 0), recency (desc), file order on ties.
 * Budget: at most 10 entries and 2,000 estimated tokens of prompt text; an entry
 * that would overflow the token budget is skipped and the next one is tried.
 */
export function selectMemory(input: RankMemoryInput): MemorySelection {
  const candidates: Array<{ entry: CiMemoryEntry; overlap: number; index: number }> = [];
  let skipped = 0;

  for (const line of input.memoryJsonl.split('\n')) {
    if (!line.trim()) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      skipped++;
      continue;
    }
    const parsed = CiMemoryEntry.safeParse(raw);
    if (!parsed.success) {
      skipped++;
      continue;
    }
    const entry = parsed.data;
    candidates.push({
      entry,
      overlap: calculateOverlap(entry, input.changedPaths, input.addedIdentifiers),
      index: candidates.length,
    });
  }

  candidates.sort((a, b) => {
    if (a.overlap !== b.overlap) return b.overlap - a.overlap;
    const aConf = a.entry.confidence ?? 0;
    const bConf = b.entry.confidence ?? 0;
    if (aConf !== bConf) return bConf - aConf;
    const recency = updatedAtMs(b.entry) - updatedAtMs(a.entry);
    return recency !== 0 ? recency : a.index - b.index;
  });

  const pulled: CiArtifactMemory[] = [];
  const promptEntries: string[] = [];
  let totalTokens = 0;
  for (const { entry } of candidates) {
    if (pulled.length >= MEMORY_MAX_ENTRIES) break;
    const promptText = memoryPromptEntry(entry);
    const tokens = estimateTokens(promptText);
    if (totalTokens + tokens > MEMORY_MAX_TOKENS) continue;
    totalTokens += tokens;
    promptEntries.push(promptText);
    pulled.push({
      id: entry.id,
      scope: entry.scope,
      kind: entry.kind,
      text: entry.content.slice(0, MEMORY_ARTIFACT_TEXT_MAX),
    });
  }

  return { pulled, promptEntries, available: candidates.length, skipped };
}

/** The selected entries in artifact form (`memory_pulled`). */
export function rankMemory(input: RankMemoryInput): CiArtifactMemory[] {
  return selectMemory(input).pulled;
}
