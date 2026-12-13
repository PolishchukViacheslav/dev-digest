import type { BriefInput, ReviewRecord, RunSummary } from "@devdigest/shared";

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/**
 * The most recent completed review: review rows are written only when a run completes, so the
 * newest row by `created_at` across agents is it. Null when there is none.
 */
export function latestReview(reviews: readonly ReviewRecord[]): ReviewRecord | null {
  let latest: ReviewRecord | null = null;
  for (const review of reviews) {
    if (latest === null || Date.parse(review.created_at) > Date.parse(latest.created_at)) {
      latest = review;
    }
  }
  return latest;
}

/** The run that produced a review (carries cost and tokens), if it is in the history. */
export function runOfReview(review: ReviewRecord, runs: readonly RunSummary[]): RunSummary | null {
  return review.run_id === null ? null : (runs.find((r) => r.run_id === review.run_id) ?? null);
}

/** Inputs worth telling the reader about: everything that was not used as is. */
export function unusedInputs(inputs: readonly BriefInput[]): BriefInput[] {
  return inputs.filter((input) => input.status !== "used");
}
