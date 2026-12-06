import type { BlastRadiusResponse } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

/** GitHub link to `file:line` at the indexed commit; null when the repo or the sha is unknown. */
export function callerHref(
  repoFullName: string | null,
  sha: string | null,
  caller: { file: string; line: number },
): string | null {
  if (!repoFullName || !sha) return null;
  return githubBlobUrl(repoFullName, sha, caller.file, caller.line);
}

/** Changed symbols nobody calls (not present in `downstream`), in input order, without duplicates. */
export function symbolsWithoutCallers(
  data: Pick<BlastRadiusResponse, "changed_symbols" | "downstream">,
): string[] {
  const called = new Set(data.downstream.map((d) => d.symbol));
  return [...new Set(data.changed_symbols.map((c) => c.name))].filter((name) => !called.has(name));
}

const CALLABLE_KINDS = new Set(["function", "method"]);

/** Identity of a symbol across `changed_symbols` and `downstream` (name + declaring file). */
export function symbolKey(s: { symbol: string; file: string } | { name: string; file: string }): string {
  return `${"symbol" in s ? s.symbol : s.name}\u0000${s.file}`;
}

/** Keys of changed symbols whose kind is function-like (rendered as `name()`). */
export function callableSymbolKeys(data: Pick<BlastRadiusResponse, "changed_symbols">): Set<string> {
  return new Set(data.changed_symbols.filter((c) => CALLABLE_KINDS.has(c.kind)).map(symbolKey));
}
