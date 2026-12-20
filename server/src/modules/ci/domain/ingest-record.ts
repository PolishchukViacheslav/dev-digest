import { CiResultArtifact, RunTrace, RunSummary, WorkflowRunMeta, CiSlug, CiArtifactLogLine } from '@devdigest/shared';
import { PR_TITLE_MAX } from '../constants.js';

export interface IngestRecord {
  agentRunInsert: {
    source: 'ci';
    status: 'done' | 'failed';
    ranAt: Date;
    error: string | null;
  };
  runTrace: RunTrace;
  ciRunInsert: {
    prTitle: string;
    githubUrl: string;
    source: 'gha';
    verdict: string | null;
    errorKind: string | null;
    gateTriggered: boolean | null;
    critical: number;
    warning: number;
    suggestion: number;
    findings: unknown[];
  };
}

/**
 * Build an ingest record from a verified CI artifact and run metadata.
 * Creates:
 * - agent_runs row (source='ci', status from outcome)
 * - run_traces row with CI-specific config fields
 * - ci_runs row with repository/PR details and findings summary
 */
export function buildIngestRecord(
  artifact: CiResultArtifact,
  run: WorkflowRunMeta,
  agentName: string,
): IngestRecord {
  const outcome = artifact.outcome;
  const prov = artifact.provenance;

  // Determine agent run status
  const agentRunStatus = outcome.status === 'failed' ? 'failed' : 'done';
  const errorKind = outcome.error_kind ?? null;

  // Build run trace
  const trace: RunTrace = {
    config: {
      agent: agentName,
      model: outcome.model || prov.model,
      provider: outcome.provider || prov.provider,
      version: String(prov.manifest_version ?? ''),
      source: 'ci',
      commit_sha: prov.config_sha,
      config_sha: prov.config_sha,
      runner_version: prov.runner_version,
      dependencies: prov.dependencies,
      repository: prov.repository,
      actions_run_url: run.html_url,
      pr: prov.pr_number,
    },
    stats: {
      status: outcome.status,
      blockers: outcome.blockers ?? 0,
      findings: {
        critical: outcome.critical,
        warning: outcome.warning,
        suggestion: outcome.suggestion,
      },
      tokens: {
        input: outcome.tokens_in,
        output: outcome.tokens_out,
      },
      cost_usd: outcome.cost_usd,
      duration_ms: outcome.duration_ms,
      grounding: outcome.grounding,
    },
    prompt_assembly: {
      system: '',
      user: '',
      skills: formatSkillHeadings(prov.skills),
    },
    tool_calls: [],
    raw_output: '',
    // Memory pulled (from artifact, converted to trace format)
    memory_pulled: outcome.memory_pulled.map((m) => ({
      id: m.id,
      scope: m.scope,
      kind: m.kind,
      text: m.text,
      pr: null,
    })),
    specs_read: [],
    // Log lines
    log: outcome.log,
  } as any; // Safe cast for now since we're building a CI-specific trace

  // CI run findings
  const findingsData = outcome.findings.map((f) => ({
    severity: f.severity,
    category: f.category,
    title: f.title,
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
  }));

  return {
    agentRunInsert: {
      source: 'ci',
      status: agentRunStatus,
      ranAt: new Date(run.run_started_at),
      error: errorKind,
    },
    runTrace: trace,
    ciRunInsert: {
      prTitle: run.display_title.slice(0, PR_TITLE_MAX),
      githubUrl: run.html_url,
      source: 'gha',
      verdict: outcome.verdict,
      errorKind,
      gateTriggered: outcome.gate_triggered,
      critical: outcome.critical,
      warning: outcome.warning,
      suggestion: outcome.suggestion,
      findings: findingsData,
    },
  };
}

/**
 * Format skill slugs as prompt assembly heading lines.
 * Example: "### Skill: my-skill (ci)"
 */
function formatSkillHeadings(skills: CiSlug[]): string {
  if (skills.length === 0) return '';
  return skills.map((slug) => `### Skill: ${slug} (ci)`).join('\n');
}
