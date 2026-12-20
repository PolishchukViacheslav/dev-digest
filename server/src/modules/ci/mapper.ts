import { CiInstallation, CiRun } from '@devdigest/shared';

/**
 * Map database rows to contract types (CI-AC4: never return raw $inferSelect rows).
 */

export function toCiInstallation(row: any): CiInstallation {
  return {
    id: row.id,
    agent_id: row.agent_id,
    repo: row.repo,
    target_type: row.target_type,
    status: row.status,
    manifest_path: row.manifest_path,
    manifest_version: row.manifest_version,
    ci_file_version: row.ci_file_version,
    setup_pr_url: row.setup_pr_url,
    setup_pr_number: row.setup_pr_number,
    update_available: row.update_available ?? false,
    runs_ingested: row.runs_ingested ?? false,
    installed_at: row.installed_at?.toISOString() || new Date().toISOString(),
    last_run: null, // Populated separately if needed
  };
}

export function toCiRun(row: any): CiRun {
  return {
    id: row.id,
    run_id: row.agentRunId,
    agent_id: null,
    agent_name: 'unknown',
    repo: row.repo || '',
    pr_number: 0,
    pr_title: row.prTitle || '',
    head_sha: row.headSha,
    ran_at: row.ranAt?.toISOString() || new Date().toISOString(),
    duration_s: null,
    status: 'succeeded' as const,
    error_kind: row.errorKind,
    verdict: row.verdict || 'comment',
    gate_triggered: row.gateTriggered,
    findings: {
      critical: row.critical || 0,
      warning: row.warning || 0,
      suggestion: row.suggestion || 0,
    },
    findings_count: (row.critical || 0) + (row.warning || 0) + (row.suggestion || 0),
    cost_usd: null,
    source: 'gha' as const,
    actions_run_url: '',
  };
}
