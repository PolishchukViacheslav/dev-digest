import type { CostSummary, RunCostSource } from "@devdigest/shared";

/** "billed" only when every counted amount was reported by the provider; otherwise "estimated". */
export type Provenance = "billed" | "estimated";

/** Provenance of a whole slice (window, agent row): null when no run has a known cost.
 *  A mix of billed and estimated runs counts as estimated. */
export function provenanceOfSummary(summary: Pick<CostSummary, "basis">): Provenance | null {
  if (summary.basis === "none") return null;
  return summary.basis === "billed" ? "billed" : "estimated";
}

/** Provenance of a breakdown slice (by agent, by model) from its billed and estimated amounts. */
export function provenanceOfAmounts(amounts: {
  billed_usd: number;
  estimated_usd: number;
}): Provenance | null {
  if (amounts.estimated_usd > 0) return "estimated";
  return amounts.billed_usd > 0 ? "billed" : null;
}

/** Provenance of a list of recent runs: only runs with a known cost count; a stored run without a
 *  source counts as estimated. Null when no run has a known cost. */
export function provenanceOfRuns(
  runs: ReadonlyArray<{ cost_source: RunCostSource | null }>,
): Provenance | null {
  const known = runs.filter((r) => r.cost_source !== null);
  if (known.length === 0) return null;
  return known.every((r) => r.cost_source === "provider") ? "billed" : "estimated";
}
