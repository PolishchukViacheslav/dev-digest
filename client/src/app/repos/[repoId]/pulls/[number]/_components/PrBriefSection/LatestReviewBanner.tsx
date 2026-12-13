"use client";

import type { Verdict } from "@devdigest/shared";
import { usePrReviews, usePrRuns } from "@/lib/hooks/reviews";
import { VerdictBanner } from "../VerdictBanner/VerdictBanner";
import { latestReview, runOfReview } from "./briefState";

/** The verdict of the most recent completed review, with the cost and tokens of its run. */
export function LatestReviewBanner({ prId }: { prId: string }) {
  const reviews = usePrReviews(prId);
  const runs = usePrRuns(prId);
  const review = latestReview(reviews.data ?? []);
  if (review === null || review.verdict === null) return null;

  const run = runOfReview(review, runs.data ?? []);
  return (
    <VerdictBanner
      verdict={review.verdict as Verdict}
      summary={review.summary}
      score={review.score}
      findingsCount={review.findings.length}
      blockers={run?.blockers ?? 0}
      agentName={review.agent_name}
      costUsd={run?.cost_usd ?? null}
      tokensIn={run?.tokens_in ?? null}
      tokensOut={run?.tokens_out ?? null}
    />
  );
}
