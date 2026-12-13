/** A deep-link target inside the diff: a changed file and an optional new-side line. */
export type DiffFocus = { file: string; line: number | null };
