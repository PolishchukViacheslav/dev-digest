/** Pure helpers for the skill VersionsTab. */

export interface DiffLine {
  kind: "add" | "del" | "same";
  text: string;
}

/** Above this many LCS cells (old lines × new lines) the diff falls back to "all removed, all added". */
const MAX_DIFF_CELLS = 1_000_000;

/** Line diff of two skill bodies (longest common subsequence), old → new. */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  if ((n + 1) * width > MAX_DIFF_CELLS) {
    return [
      ...a.map((text) => ({ kind: "del" as const, text })),
      ...b.map((text) => ({ kind: "add" as const, text })),
    ];
  }
  // lcs[i * width + j] = length of the LCS of a[i..] and b[j..].
  const lcs = new Uint32Array((n + 1) * width);
  const at = (i: number, j: number) => lcs[i * width + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const oldLine = a[i];
    const newLine = b[j];
    if (i < n && j < m && oldLine === newLine) {
      out.push({ kind: "same", text: oldLine ?? "" });
      i++;
      j++;
    } else if (j >= m || (i < n && at(i + 1, j) >= at(i, j + 1))) {
      out.push({ kind: "del", text: oldLine ?? "" });
      i++;
    } else {
      out.push({ kind: "add", text: newLine ?? "" });
      j++;
    }
  }
  return out;
}

/** A version's timestamp in the viewer's locale; the raw value if it doesn't parse. */
export function formatVersionDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
