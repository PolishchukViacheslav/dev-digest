import { createHash } from 'node:crypto';
import type { CiInstallationStatus } from '@devdigest/shared';

/**
 * The CI file version: the first 12 hex chars of the SHA-256 of the shipped CI file.
 */
export function ciFileVersion(contents: string): string {
  const hash = createHash('sha256');
  hash.update(contents, 'utf-8');
  return hash.digest('hex').slice(0, 12);
}

/**
 * An update is available when the agent config version moved past the manifest version at export.
 */
export function isUpdateAvailable(agentVersion: number, manifestVersion: number | undefined): boolean {
  if (manifestVersion === undefined) return false;
  return agentVersion > manifestVersion;
}

/**
 * Only GitHub Actions ('gha') runs are ingested; other targets keep their results in their own CI.
 */
export function areRunsIngested(target: string): boolean {
  return target === 'gha';
}

/** The PR number at the end of a GitHub pull-request URL (`…/pull/12` → 12), or null. */
export function prNumberFromUrl(url: string | null): number | null {
  const match = url ? /\/pull\/(\d+)(?:[/?#].*)?$/.exec(url) : null;
  return match ? Number(match[1]) : null;
}

/**
 * The installation status after reading its setup PR: merged → active, closed without merge →
 * pr_closed, still open → unchanged (null).
 */
export function statusFromSetupPr(prState: 'open' | 'closed' | 'merged'): CiInstallationStatus | null {
  if (prState === 'merged') return 'active';
  if (prState === 'closed') return 'pr_closed';
  return null;
}
