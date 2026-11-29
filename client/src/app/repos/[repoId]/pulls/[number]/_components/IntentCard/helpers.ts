import type { PrIntent } from "@devdigest/shared";

/** The backend flagged missing context, or it is not confident in the result. */
export function isLowContext(record: Pick<PrIntent, "confidence" | "missing_context">): boolean {
  return record.confidence === "low" || record.missing_context.length > 0;
}

export function shortSha(sha: string | null): string {
  return sha ? sha.slice(0, 7) : "—";
}
