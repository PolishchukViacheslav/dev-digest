import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Version tracking for the CI runner artifact.
 * Reads version info from package.json files and the Node.js runtime.
 */

export interface VersionInfo {
  runner_version: string;
  reviewer_core_version: string;
  node_version: string;
}

/**
 * Read version information from package.json files.
 * Returns the runner version, reviewer-core version, and Node.js version.
 */
export function getVersionInfo(devdigestDir: string, readFile: typeof readFileSync = readFileSync): VersionInfo {
  let runnerVersion = '0.0.0';
  let reviewerCoreVersion = '0.0.0';

  try {
    // Read agent-runner package.json
    const runnerPkgPath = path.resolve(devdigestDir, '../package.json');
    const runnerPkg = JSON.parse(readFile(runnerPkgPath, 'utf8'));
    runnerVersion = runnerPkg.version ?? '0.0.0';
  } catch {
    // Use default if not found
  }

  try {
    // Read reviewer-core package.json (relative to agent-runner)
    const reviewerPkgPath = path.resolve(devdigestDir, '../../reviewer-core/package.json');
    const reviewerPkg = JSON.parse(readFile(reviewerPkgPath, 'utf8'));
    reviewerCoreVersion = reviewerPkg.version ?? '0.0.0';
  } catch {
    // Use default if not found
  }

  return {
    runner_version: runnerVersion,
    reviewer_core_version: reviewerCoreVersion,
    node_version: process.version,
  };
}
