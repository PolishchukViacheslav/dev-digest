import { FEATURE_MODELS } from "@devdigest/shared";
import type { OnboardingSkeletonReason, Settings } from "@devdigest/shared";

export const SECTION_KINDS = [
  "architecture",
  "critical_paths",
  "run_locally",
  "reading_path",
  "first_tasks",
] as const satisfies readonly string[];

/** Seven characters of a SHA, "—" when there is none. */
export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 7) : "—";
}

/** Reasons the user fixes by resyncing the index. */
export function isIndexReason(reason: OnboardingSkeletonReason): boolean {
  return reason === "index_missing" || reason === "index_incomplete";
}

/** Reasons a second attempt can plausibly fix (a model request failed or came back invalid). */
export function isRetryReason(reason: OnboardingSkeletonReason): boolean {
  return reason === "model_failed" || reason === "model_invalid_output";
}

/**
 * The provider the workspace resolves for the onboarding feature now: the Settings override, else the
 * default. A skeleton tour stores no provider, so this is what a missing key refers to.
 */
export function onboardingProvider(settings: Settings | undefined): string {
  const override = settings?.feature_models?.onboarding?.provider;
  if (override) return override;
  return FEATURE_MODELS.find((f) => f.id === "onboarding")?.defaultProvider ?? "";
}
