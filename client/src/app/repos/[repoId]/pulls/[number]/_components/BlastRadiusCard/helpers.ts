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
