import type {
  CiArtifactFinding,
  CiErrorKind,
  CiResultArtifact,
  CiRunStatus,
  CiSlug,
  CiVerdict,
  MemoryKind,
  MemoryPulled,
  RunTrace,
  WorkflowRunMeta,
} from '@devdigest/shared';
import { PR_TITLE_MAX } from '../constants.js';

/**
 * A CI trace: a RunTrace whose memory entries also keep their id, scope and kind
 * (the entry shape of the artifact's `memory_pulled`).
 */
export type CiRunTrace = Omit<RunTrace, 'memory_pulled'> & {
  memory_pulled: Array<MemoryPulled & { id: string; scope: 'repo' | 'global'; kind: MemoryKind }>;
};

/** Everything stored for one accepted GitHub Actions run: the agent run, its trace and its CI details. */
export interface IngestRecord {
  agentRun: {
    status: 'done' | 'failed';
    /** Start time of the workflow run. */
    ranAt: Date;
    provider: string;
    model: string;
    durationMs: number;
    tokensIn: number | null;
    tokensOut: number | null;
    costUsd: number | null;
    /** Stored only with a known cost; null for artifacts of older runners. */
    costSource: 'provider' | 'estimate' | null;
    findingsCount: number;
    blockers: number | null;
    grounding: string | null;
    error: string | null;
  };
  runTrace: CiRunTrace;
  ciRun: {
    githubRunId: number;
    runAttempt: number;
    repo: string;
    prNumber: number;
    prTitle: string;
    headSha: string;
    ranAt: Date;
    status: CiRunStatus;
    errorKind: CiErrorKind | null;
    verdict: CiVerdict | null;
    gateTriggered: boolean | null;
    critical: number;
    warning: number;
    suggestion: number;
    findings: CiArtifactFinding[];
    /** The Actions run link from the GitHub API, never from the artifact. */
    githubUrl: string;
  };
}

/** "kept/total passed", the grounding text local runs store; null when the run never reached grounding. */
function groundingText(grounding: CiResultArtifact['outcome']['grounding']): string | null {
  if (!grounding) return null;
  return `${grounding.kept}/${grounding.kept + grounding.dropped} passed`;
}

/**
 * Severity counts taken from the artifact's own findings list, never from its count fields: the
 * artifact is untrusted, and the runner writes the counts from the same (≤ 50, clamped) list.
 */
export function countFindings(
  findings: CiArtifactFinding[],
): { critical: number; warning: number; suggestion: number; total: number } {
  const counts = { critical: 0, warning: 0, suggestion: 0, total: findings.length };
  for (const f of findings) {
    if (f.severity === 'CRITICAL') counts.critical++;
    else if (f.severity === 'WARNING') counts.warning++;
    else counts.suggestion++;
  }
  return counts;
}

/** Skill slugs as the prompt-assembly heading lines local traces use (slugs only, no bodies). */
function formatSkillHeadings(skills: CiSlug[]): string | null {
  if (skills.length === 0) return null;
  return skills.map((slug) => `### Skill: ${slug} (ci)`).join('\n');
}

/**
 * Build what is stored for a VERIFIED artifact (see verifyArtifact) and its workflow run.
 * Run metadata that GitHub reports (head SHA, start time, link, title) wins over the artifact.
 * `agentName` is the installation's agent (the artifact's `agent` is informational only).
 */
export function buildIngestRecord(
  artifact: CiResultArtifact,
  run: WorkflowRunMeta,
  ctx: { agentName: string; repo: string },
): IngestRecord {
  const outcome = artifact.outcome;
  const prov = artifact.provenance;
  const ranAt = new Date(run.run_started_at);
  const grounding = groundingText(outcome.grounding);
  const errorKind = outcome.error_kind ?? null;
  const counts = countFindings(outcome.findings);
  // A failed run stays failed; otherwise the status follows the findings actually listed.
  const status: CiRunStatus =
    outcome.status === 'failed' ? 'failed' : counts.total > 0 ? 'succeeded' : 'no_findings';
  // Blockers are a subset of the findings.
  const blockers = outcome.blockers === null ? null : Math.min(outcome.blockers, counts.total);

  const runTrace: CiRunTrace = {
    config: {
      agent: ctx.agentName,
      version: prov.manifest_version != null ? String(prov.manifest_version) : null,
      provider: prov.provider,
      model: prov.model,
      pr: prov.pr_number,
      source: 'ci',
      commit_sha: run.head_sha,
      config_sha: prov.config_sha,
      runner_version: prov.runner_version,
      dependencies: { ...prov.dependencies },
      repository: ctx.repo,
      actions_run_url: run.html_url,
    },
    stats: {
      duration_ms: outcome.duration_ms,
      tokens_in: outcome.tokens_in ?? 0,
      tokens_out: outcome.tokens_out ?? 0,
      findings: counts.total,
      grounding: grounding ?? '—',
      cost_usd: outcome.cost_usd,
    },
    prompt_assembly: {
      system: '',
      user: '',
      skills: formatSkillHeadings(prov.skills),
    },
    tool_calls: [],
    raw_output: '',
    memory_pulled: outcome.memory_pulled.map((m) => ({
      id: m.id,
      scope: m.scope,
      kind: m.kind,
      text: m.text,
      pr: null,
    })),
    specs_read: [],
    log: outcome.log,
  };

  return {
    agentRun: {
      status: status === 'failed' ? 'failed' : 'done',
      ranAt,
      provider: prov.provider,
      model: prov.model,
      durationMs: outcome.duration_ms,
      tokensIn: outcome.tokens_in,
      tokensOut: outcome.tokens_out,
      costUsd: outcome.cost_usd,
      costSource: outcome.cost_usd === null ? null : (outcome.cost_source ?? null),
      findingsCount: counts.total,
      blockers,
      grounding,
      error: errorKind,
    },
    runTrace,
    ciRun: {
      githubRunId: run.id,
      // GitHub numbers attempts from 1; the field is absent on some payloads.
      runAttempt: run.run_attempt ?? prov.run_attempt ?? 1,
      repo: ctx.repo,
      prNumber: prov.pr_number,
      prTitle: run.display_title.slice(0, PR_TITLE_MAX),
      headSha: run.head_sha,
      ranAt,
      status,
      errorKind,
      verdict: outcome.verdict,
      gateTriggered: outcome.gate_triggered,
      critical: counts.critical,
      warning: counts.warning,
      suggestion: counts.suggestion,
      findings: outcome.findings.map((f) => ({
        severity: f.severity,
        category: f.category,
        title: f.title,
        file: f.file,
        start_line: f.start_line,
        end_line: f.end_line,
      })),
      githubUrl: run.html_url,
    },
  };
}
