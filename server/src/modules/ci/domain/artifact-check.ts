import { CiResultArtifact, WorkflowRunMeta } from '@devdigest/shared';

export type ArtifactCheckReason =
  | 'invalid_json'
  | 'unsupported_version'
  | 'schema'
  | 'not_gha'
  | 'repo_mismatch'
  | 'fork'
  | 'pr_mismatch'
  | 'sha_mismatch'
  | 'run_mismatch'
  | 'wrong_repo';

export type ArtifactCheckResult =
  | { ok: true; artifact: CiResultArtifact }
  | { ok: false; reason: ArtifactCheckReason };

/**
 * Verify a CI artifact against the run that generated it.
 * Checks:
 * - JSON parse succeeds
 * - schema_version === 2
 * - CiResultArtifact schema passes
 * - ci_system === 'gha' (only GitHub Actions runs are verified)
 * - repository_id matches the run's repository_id
 * - run is not from a fork (head_repository_id === repository_id)
 * - pr_number matches a PR in the run's pull_requests list
 * - head_sha matches the run's head_sha
 * - run_id matches the run's id
 * - repository matches the installation repo (case-insensitive)
 */
export function verifyArtifact(
  raw: string,
  run: WorkflowRunMeta,
  installationRepo: string,
): ArtifactCheckResult {
  // Parse JSON
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  // Check schema version
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, reason: 'schema' };
  }
  if (!('schema_version' in parsed) || parsed.schema_version !== 2) {
    return { ok: false, reason: 'unsupported_version' };
  }

  // Parse and validate against schema
  const result = CiResultArtifact.safeParse(parsed);
  if (!result.success) {
    return { ok: false, reason: 'schema' };
  }
  const artifact = result.data;

  // Check ci_system is gha
  if (artifact.provenance.ci_system !== 'gha') {
    return { ok: false, reason: 'not_gha' };
  }

  // Check repository_id matches
  if (artifact.provenance.repository_id !== run.repository_id) {
    return { ok: false, reason: 'repo_mismatch' };
  }

  // Check it's not from a fork
  if (run.head_repository_id !== run.repository_id) {
    return { ok: false, reason: 'fork' };
  }

  // Check PR number is in the run's pull_requests
  const prNumbers = run.pull_requests.map((pr) => pr.number);
  if (!prNumbers.includes(artifact.provenance.pr_number)) {
    return { ok: false, reason: 'pr_mismatch' };
  }

  // Check head_sha matches
  if (artifact.provenance.head_sha !== run.head_sha) {
    return { ok: false, reason: 'sha_mismatch' };
  }

  // Check run_id matches
  if (artifact.provenance.run_id !== run.id) {
    return { ok: false, reason: 'run_mismatch' };
  }

  // Check repository name matches (case-insensitive)
  if (artifact.provenance.repository.toLowerCase() !== installationRepo.toLowerCase()) {
    return { ok: false, reason: 'wrong_repo' };
  }

  return { ok: true, artifact };
}
