/**
 * Pure reading of an eval case's unified diff: which files it touches and which new-side lines it adds.
 * Mirrors the server's rules (server/src/modules/eval/domain/manual-input.ts and expectation.ts) so the
 * editor flags the same inputs the API rejects: a file section starts at a `--- ` line directly followed
 * by `+++ <path>` outside a hunk, the `b/` prefix is optional, and hunk bounds come from the `@@` counts,
 * so `---`/`+++` text inside a hunk is never read as a header.
 */

const HUNK_RE = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

type DiffSection = { file: string | null; added: number[] };

/** New-side path of a `+++` header (tab-suffixed timestamps dropped, `b/` stripped); null for /dev/null. */
function newSidePath(raw: string): string | null {
  const path = (raw.split("\t")[0] ?? "").trim();
  if (path === "" || path === "/dev/null") return null;
  return path.startsWith("b/") ? path.slice(2) : path;
}

/** File sections in order, each with the new-side numbers of its `+` lines. A deleted file has `file: null`. */
function diffSections(diff: string): DiffSection[] {
  const lines = diff.replace(/\r\n?/g, "\n").split("\n");
  const sections: DiffSection[] = [];
  let current: DiffSection | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let newNo = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (oldLeft > 0 || newLeft > 0) {
      const c = line[0];
      if (c === "+") {
        current?.added.push(newNo);
        newNo++;
        newLeft--;
      } else if (c === "-") {
        oldLeft--;
      } else if (c === " " || line === "") {
        newNo++;
        newLeft--;
        oldLeft--;
      }
      continue;
    }
    const next = lines[i + 1];
    if (line.startsWith("--- ") && next?.startsWith("+++ ")) {
      current = { file: newSidePath(next.slice(4)), added: [] };
      sections.push(current);
      i++;
      continue;
    }
    const hunk = HUNK_RE.exec(line);
    if (hunk) {
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newNo = Number(hunk[2]);
      newLeft = hunk[3] === undefined ? 1 : Number(hunk[3]);
    }
  }
  return sections;
}

/** New-side paths of the diff's file sections, in order, without duplicates (deleted files have none). */
export function diffFiles(diff: string): string[] {
  const files: string[] = [];
  for (const section of diffSections(diff)) {
    if (section.file !== null && !files.includes(section.file)) files.push(section.file);
  }
  return files;
}

/** Does the 1-based new-file range [start, end] of `file` contain a line the diff adds? */
export function touchesAddedLine(diff: string, file: string, start: number, end: number): boolean {
  return diffSections(diff).some(
    (section) => section.file === file && section.added.some((line) => line >= start && line <= end),
  );
}

/**
 * Where a new expectation should point: the first added line of the first file that adds one, else line 1
 * of the first file. `file` is "" when the diff names no file yet.
 */
export function firstAddedLine(diff: string): { file: string; line: number } {
  const sections = diffSections(diff).filter((section) => section.file !== null);
  const withAdded = sections.find((section) => section.added.length > 0);
  if (withAdded) return { file: withAdded.file ?? "", line: withAdded.added[0] ?? 1 };
  return { file: sections[0]?.file ?? "", line: 1 };
}
