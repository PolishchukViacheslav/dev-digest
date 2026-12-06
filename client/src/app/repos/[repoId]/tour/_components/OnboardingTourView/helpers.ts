import { FEATURE_MODELS } from "@devdigest/shared";
import type { OnboardingSkeletonReason, Settings } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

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

/** Tour section anchor id; the "On this page" links point at it. */
export function sectionAnchor(kind: (typeof SECTION_KINDS)[number]): string {
  return `tour-${kind}`;
}

/** What the copy button puts on the clipboard: the command, from its package directory when not the root. */
export function commandToCopy(step: { command: string; cwd: string }): string {
  return step.cwd === "." ? step.command : `cd ${step.cwd} && ${step.command}`;
}

/** The file at the indexed commit on GitHub, or null when there is no repo name or no indexed SHA to pin it to. */
export function tourFileUrl(
  fullName: string | null | undefined,
  sha: string | null | undefined,
  path: string,
): string | null {
  return fullName && sha ? githubBlobUrl(fullName, sha, path) : null;
}
