export interface FileRef {
  file: string;
  /** First line of the reference, or null when the ref names only a file. */
  line: number | null;
}

const LINE_SUFFIX = /^(\d+)(?:-\d+)?$/;

/** "path:12-20" -> { file: "path", line: 12 }; "path:12" -> 12; no valid suffix -> the whole text is the file. */
export function parseFileRef(ref: string): FileRef {
  const at = ref.lastIndexOf(":");
  if (at > 0) {
    const match = LINE_SUFFIX.exec(ref.slice(at + 1));
    const line = match ? Number(match[1]) : 0;
    if (line >= 1) return { file: ref.slice(0, at), line };
  }
  return { file: ref, line: null };
}

/** Files changed deep link; the page reads ?tab=diff&file=<path>&line=<n>. */
export function diffHref(pathname: string, file: string, line: number | null): string {
  const params = new URLSearchParams({ tab: "diff", file });
  if (line !== null) params.set("line", String(line));
  return `${pathname}?${params.toString()}`;
}
