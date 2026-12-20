import { readFileSync } from 'node:fs';
import type { CiArtifactMemory } from '@devdigest/shared';
import { CiMemoryEntry } from '@devdigest/shared';
import { estimateTokens } from '@devdigest/reviewer-core';

/**
 * Memory ranking for CI runs. Reads .devdigest/memory.jsonl, parses entries,
 * and ranks them by lexical overlap with the diff, then confidence, then recency.
 * Returns ≤10 entries totaling ≤2000 tokens.
 */

export interface MemoryRankingDeps {
  readFile?: typeof readFileSync;
}

export interface RankMemoryInput {
  /**
   * The changed paths from the diff (file paths that were added/modified/deleted).
   */
  changedPaths: string[];
  /**
   * Identifiers from added lines (function names, class names, etc. from the diff).
   */
  addedIdentifiers: string[];
  /**
   * Content of .devdigest/memory.jsonl (or empty string if file is missing).
   */
  memoryJsonl: string;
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
 * Calculate overlap score between memory entry text and diff content.
 * Returns a number 0-1 indicating how relevant the entry is to the diff.
 */
function calculateOverlap(
  entry: CiMemoryEntry,
  changedPaths: string[],
  addedIdentifiers: string[],
): number {
  const entryText = entry.content.toLowerCase();
  const entryPaths = extractPaths(entryText);
  const entryIdents = extractIdentifiers(entryText);

  let overlap = 0;

  // Path matches (each is worth 0.3)
  for (const path of changedPaths) {
    if (entryPaths.some((ep) => ep.includes(path) || path.includes(ep))) {
      overlap += 0.3;
    }
  }

  // Identifier matches (each is worth 0.1)
  for (const ident of addedIdentifiers) {
    if (entryIdents.includes(ident.toLowerCase())) {
      overlap += 0.1;
    }
  }

  // Clamp to [0, 1]
  return Math.min(1, overlap);
}

/**
 * Rank and select memory entries for the CI run.
 * Returns up to 10 entries totaling ≤2000 tokens, ranked by:
 * 1. Overlap with diff (paths + identifiers)
 * 2. Confidence
 * 3. Recency (updated_at)
 */
export function rankMemory(input: RankMemoryInput, deps?: MemoryRankingDeps): CiArtifactMemory[] {
  if (!input.memoryJsonl.trim()) {
    return [];
  }

  interface ParsedEntryWithOverlap {
    entry: CiMemoryEntry;
    overlap: number;
  }

  const entries: ParsedEntryWithOverlap[] = [];

  // Parse each line of the JSONL file
  for (const line of input.memoryJsonl.split('\n')) {
    if (!line.trim()) continue;

    try {
      const raw = JSON.parse(line);
      const result = CiMemoryEntry.safeParse(raw);
      if (!result.success) {
        continue;
      }

      const entry = result.data;
      const overlap = calculateOverlap(entry, input.changedPaths, input.addedIdentifiers);
      entries.push({ entry, overlap });
    } catch {
      // Skip malformed entries
    }
  }

  // Sort by overlap (desc), then confidence (desc), then updated_at (desc)
  entries.sort((a, b) => {
    if (a.overlap !== b.overlap) {
      return b.overlap - a.overlap;
    }
    const aConf = a.entry.confidence ?? 0;
    const bConf = b.entry.confidence ?? 0;
    if (aConf !== bConf) {
      return bConf - aConf;
    }
    return new Date(b.entry.updated_at).getTime() - new Date(a.entry.updated_at).getTime();
  });

  // Select entries up to 10 and 2000 tokens
  const result: CiArtifactMemory[] = [];
  let totalTokens = 0;

  for (const { entry } of entries) {
    if (result.length >= 10) break;

    // Estimate tokens for this entry's text
    const entryTokens = estimateTokens(entry.content);
    if (totalTokens + entryTokens > 2000) break;

    result.push({
      id: entry.id,
      scope: entry.scope,
      kind: entry.kind,
      text: entry.content.length > 500 ? entry.content.slice(0, 500) : entry.content,
    });

    totalTokens += entryTokens;
  }

  return result;
}
