import { createHash } from 'node:crypto';

/**
 * Generate the CI file version identifier (first 12 hex chars of SHA-256).
 * This uniquely identifies a CI file content and helps detect when updates are available.
 */
export function ciFileVersion(contents: string): string {
  const hash = createHash('sha256');
  hash.update(contents, 'utf-8');
  return hash.digest('hex').slice(0, 12);
}

/**
 * Determine if an update is available based on agent and manifest versions.
 * Updates are available when the agent config version > manifest version at export.
 */
export function isUpdateAvailable(agentVersion: number, manifestVersion: number | undefined): boolean {
  if (manifestVersion === undefined) return false;
  return agentVersion > manifestVersion;
}

/**
 * Determine if runs are ingested for a given CI target.
 * Only GitHub Actions ('gha') runs are automatically ingested.
 * Other targets ('circle', 'jenkins', 'cli') require manual verification.
 */
export function areRunsIngested(target: string): boolean {
  return target === 'gha';
}
