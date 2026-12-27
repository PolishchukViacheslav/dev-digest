import type { CiArtifactFinding, CiArtifactLogLine, CiArtifactMemory, CiErrorKind, Verdict } from '@devdigest/shared';
import { CiResultArtifact, CiFailOn } from '@devdigest/shared';
import { RunnerError } from './errors.js';
import { redactSecrets } from './redact.js';

export interface BuildResultArtifactInput {
  ciSystem: 'gha' | 'circle' | 'jenkins' | 'cli';
  repository: string;
  repositoryId: number | null;
  prNumber: number;
  headSha: string;
  configSha: string | null;
  runId: number | null;
  runAttempt: number | null;
  agent: string;
  manifestVersion: number | null;
  skills: string[];
  model: string;
  provider: string;
  runnerVersion: string;
  dependencies: { reviewer_core: string; node: string };
  findings: CiArtifactFinding[];
  grounding: { kept: number; dropped: number } | null;
  verdict: Verdict | null;
  failOn: ReturnType<typeof CiFailOn.parse> | null;
  gateTriggered: boolean | null;
  blockers: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  /** Where `costUsd` came from (provider charge or price book); null when unknown. */
  costSource: 'provider' | 'estimate' | null;
  durationMs: number;
  memoryPulled: CiArtifactMemory[];
  logLines: CiArtifactLogLine[];
  errorKind: CiErrorKind | null;
  posted: 'github_review' | 'pr_comment' | 'none';
  /**
   * Secret values (the OpenRouter key, the GitHub token) that must never appear
   * in the artifact (CI-AC16). Every occurrence in any string field (log lines,
   * error text, titles) is replaced before size checks and validation.
   */
  secrets?: readonly (string | undefined)[];
}

function severityCounts(findings: CiArtifactFinding[]): { critical: number; warning: number; suggestion: number } {
  const counts = { critical: 0, warning: 0, suggestion: 0 };
  for (const f of findings) {
    if (f.severity === 'CRITICAL') counts.critical++;
    else if (f.severity === 'WARNING') counts.warning++;
    else counts.suggestion++;
  }
  return counts;
}

/**
 * Build and validate the v2 `devdigest-result.json` artifact.
 * Shrinks log and findings if necessary to stay under 256 KB.
 */
export function buildResultArtifact(input: BuildResultArtifactInput): CiResultArtifact {
  const counts = severityCounts(input.findings);

  // Determine status
  let status: 'succeeded' | 'no_findings' | 'failed' = 'succeeded';
  if (input.errorKind !== null) {
    status = 'failed';
  } else if (input.findings.length === 0) {
    status = 'no_findings';
  }

  // Build the artifact structure
  let artifact: any = {
    schema_version: 2,
    provenance: {
      ci_system: input.ciSystem,
      repository_id: input.repositoryId,
      repository: input.repository,
      pr_number: input.prNumber,
      head_sha: input.headSha,
      config_sha: input.configSha,
      run_id: input.runId,
      run_attempt: input.runAttempt,
      agent: input.agent,
      manifest_version: input.manifestVersion,
      skills: input.skills,
      model: input.model,
      provider: input.provider,
      runner_version: input.runnerVersion,
      dependencies: input.dependencies,
    },
    outcome: {
      status,
      error_kind: input.errorKind,
      posted_as: input.posted,
      verdict: input.verdict,
      fail_on: input.failOn,
      gate_triggered: input.gateTriggered,
      blockers: input.blockers,
      findings_count: input.findings.length,
      critical: counts.critical,
      warning: counts.warning,
      suggestion: counts.suggestion,
      findings: input.findings,
      grounding: input.grounding,
      tokens_in: input.tokensIn,
      tokens_out: input.tokensOut,
      cost_usd: input.costUsd,
      cost_source: input.costUsd === null ? null : input.costSource,
      duration_ms: input.durationMs,
      memory_pulled: input.memoryPulled,
      log: input.logLines,
    },
  };

  // Scrub secret values first: redaction only shortens strings, so the size
  // and length limits below still hold afterwards.
  artifact = redactSecrets(artifact, input.secrets ?? []);

  // Validate and shrink to fit within 256 KB
  let jsonStr = JSON.stringify(artifact);
  const maxBytes = 256 * 1024; // 256 KB

  while (jsonStr.length > maxBytes) {
    // Try shrinking findings first (up to 50)
    if (artifact.outcome.findings.length > 1) {
      artifact.outcome.findings.pop();
      artifact.outcome.findings_count = artifact.outcome.findings.length;
      // Recount by severity
      const newCounts = severityCounts(artifact.outcome.findings);
      artifact.outcome.critical = newCounts.critical;
      artifact.outcome.warning = newCounts.warning;
      artifact.outcome.suggestion = newCounts.suggestion;
    } else if (artifact.outcome.log.length > 1) {
      // Then shrink log (up to 200)
      artifact.outcome.log.pop();
    } else {
      // Last resort: truncate log message if present
      if (artifact.outcome.log.length > 0) {
        const lastLine = artifact.outcome.log[artifact.outcome.log.length - 1];
        if (lastLine.msg.length > 100) {
          lastLine.msg = lastLine.msg.slice(0, 100);
        }
      }
      break;
    }

    jsonStr = JSON.stringify(artifact);
  }

  // Validate against schema
  const result = CiResultArtifact.safeParse(artifact);
  if (!result.success) {
    throw new RunnerError(
      `Failed to build valid artifact: ${result.error.message}`,
    );
  }

  return result.data;
}
