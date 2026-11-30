/** Pure helpers for the DiffViewer. */
import type { Severity } from "@devdigest/shared";
import { HUNK_HEADER_RE, SEVERITY_RANK } from "./constants";

export interface Line {
  kind: "add" | "del" | "ctx" | "hunk";
  text: string;
  oldNo?: number;
  newNo?: number;
}

/** Parse unified-diff patch text into renderable lines with old/new line numbers. */
export function parsePatch(patch: string | null | undefined): Line[] {
  if (!patch) return [];
  const out: Line[] = [];
  let oldNo = 0;
  let newNo = 0;
  const rows = patch.split("\n");
  // A patch that ends with a newline splits into a last "", which is no line of the file.
  if (rows.at(-1) === "") rows.pop();
  for (const raw of rows) {
    // "\ No newline at end of file" annotates the line before it; it is not a line of the file
    // (numbering it would offer a comment anchor on a line GitHub doesn't have).
    if (raw.startsWith("\\")) continue;
    if (raw.startsWith("@@")) {
      const [, oldStart, newStart] = raw.match(HUNK_HEADER_RE) ?? [];
      if (oldStart && newStart) {
        oldNo = Number(oldStart);
        newNo = Number(newStart);
      }
      out.push({ kind: "hunk", text: raw });
    } else if (raw.startsWith("+")) {
      out.push({ kind: "add", text: raw.slice(1), newNo });
      newNo++;
    } else if (raw.startsWith("-")) {
      out.push({ kind: "del", text: raw.slice(1), oldNo });
      oldNo++;
    } else {
      out.push({ kind: "ctx", text: raw.slice(raw.startsWith(" ") ? 1 : 0), oldNo, newNo });
      oldNo++;
      newNo++;
    }
  }
  return out;
}

/** The worst severity among findings (CRITICAL > WARNING > SUGGESTION), or null for none. */
export function worstSeverity(findings: readonly { severity: Severity }[]): Severity | null {
  let worst: Severity | null = null;
  for (const f of findings) {
    if (worst === null || SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst]) worst = f.severity;
  }
  return worst;
}

/**
 * Where a key moves focus in a roving-focus list of `count` items, from item `index`: ArrowDown/ArrowUp
 * one step (stopping at the ends), Home/End to the first/last. Null for any other key, which the list
 * leaves alone.
 */
export function rovingIndex(key: string, index: number, count: number): number | null {
  if (index < 0 || index >= count) return null;
  switch (key) {
    case "ArrowDown":
      return Math.min(index + 1, count - 1);
    case "ArrowUp":
      return Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
