import { CiMemoryEntry } from '@devdigest/shared';
import { MEMORY_LINES_MAX, MEMORY_BYTES_MAX } from '../constants.js';

/**
 * Format memory entries as JSONL (one entry per line).
 * Respects the line and byte limits (CI-AC15):
 * - Max 200 lines
 * - Max 256 KB total
 * - Newest first (sorted by updated_at descending)
 * - Returns empty string when no entries
 */
export function memoryToJsonl(entries: CiMemoryEntry[]): string {
  if (entries.length === 0) {
    return '';
  }

  // Sort by updated_at descending (newest first)
  const sorted = [...entries].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  );

  const lines: string[] = [];
  let totalBytes = 0;

  for (const entry of sorted) {
    // Parse the entry to ensure it's valid
    const parsed = CiMemoryEntry.safeParse(entry);
    if (!parsed.success) continue;

    const line = JSON.stringify(parsed.data);
    const lineBytes = Buffer.byteLength(line, 'utf-8');

    // Check if adding this line would exceed limits
    if (lines.length >= MEMORY_LINES_MAX || totalBytes + lineBytes > MEMORY_BYTES_MAX) {
      break;
    }

    lines.push(line);
    totalBytes += lineBytes + 1; // +1 for newline
  }

  return lines.join('\n') + (lines.length > 0 ? '\n' : '');
}

/**
 * Calculate the size of memory entries as it would be encoded in JSONL.
 */
export function estimateMemoryBytes(entries: CiMemoryEntry[]): number {
  const jsonl = memoryToJsonl(entries);
  return Buffer.byteLength(jsonl, 'utf-8');
}
