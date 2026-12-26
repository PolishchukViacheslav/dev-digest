import {
  CiErrorKind,
  CiVerdict,
  MemorySource,
  type CiInstallation,
  type CiMemoryEntry,
  type CiRun,
} from '@devdigest/shared';
import type { ciInstallations, ciRuns } from '../../db/schema/ci.js';
import type { memory } from '../../db/schema/knowledge.js';
import { DELETED_AGENT_NAME, MEMORY_CONTENT_MAX } from './constants.js';
import { areRunsIngested, isUpdateAvailable } from './domain/installation.js';

/**
 * Row ↔ contract mapping for the CI store. Drizzle rows are camelCase; the contracts are snake_case.
 */

type InstallationRow = typeof ciInstallations.$inferSelect;
type CiRunRow = typeof ciRuns.$inferSelect;
type MemoryRow = Pick<
  typeof memory.$inferSelect,
  'id' | 'scope' | 'kind' | 'content' | 'confidence' | 'sources' | 'updatedAt'
>;

export interface LastRunRow {
  status: string;
  ranAt: Date;
}

/** An installation row plus the agent's current config version and the installation's latest CI run. */
export function toCiInstallation(
  row: InstallationRow,
  ctx: { agentVersion: number; lastRun: LastRunRow | null },
): CiInstallation {
  return {
    id: row.id,
    agent_id: row.agentId,
    repo: row.repo,
    target_type: row.targetType,
    status: row.status,
    manifest_path: row.manifestPath,
    manifest_version: row.manifestVersion,
    ci_file_version: row.ciFileVersion,
    setup_pr_url: row.setupPrUrl,
    setup_pr_number: row.setupPrNumber,
    update_available: isUpdateAvailable(ctx.agentVersion, row.manifestVersion),
    runs_ingested: areRunsIngested(row.targetType),
    installed_at: row.installedAt.toISOString(),
    last_run: ctx.lastRun ? { status: ctx.lastRun.status, ran_at: ctx.lastRun.ranAt.toISOString() } : null,
  };
}

/** A ci_runs row joined with its agent run (cost, duration) and agent (name; null once deleted). */
export interface CiRunJoinedRow {
  ci: CiRunRow;
  agentId: string | null;
  agentName: string | null;
  durationMs: number | null;
  costUsd: number | null;
}

export function toCiRun(row: CiRunJoinedRow): CiRun {
  const { ci } = row;
  const errorKind = CiErrorKind.safeParse(ci.errorKind);
  const verdict = CiVerdict.safeParse(ci.verdict);
  return {
    id: ci.id,
    run_id: ci.agentRunId,
    agent_id: row.agentId,
    agent_name: row.agentName ?? DELETED_AGENT_NAME,
    repo: ci.repo,
    pr_number: ci.prNumber,
    pr_title: ci.prTitle,
    head_sha: ci.headSha,
    ran_at: ci.ranAt.toISOString(),
    duration_s: row.durationMs != null ? Math.round(row.durationMs / 1000) : null,
    status: ci.status,
    error_kind: errorKind.success ? errorKind.data : null,
    verdict: verdict.success ? verdict.data : null,
    gate_triggered: ci.gateTriggered,
    findings: { critical: ci.critical, warning: ci.warning, suggestion: ci.suggestion },
    findings_count: ci.critical + ci.warning + ci.suggestion,
    cost_usd: row.costUsd,
    source: ci.source,
    actions_run_url: ci.githubUrl,
  };
}

/**
 * A memory row as one `.devdigest/memory.jsonl` entry, or null for a scope that is never exported.
 * Content is cut to the contract's 2,000 chars; malformed sources are dropped, not the entry.
 */
export function toCiMemoryEntry(row: MemoryRow): CiMemoryEntry | null {
  if (row.scope !== 'repo' && row.scope !== 'global') return null;
  const sources = Array.isArray(row.sources)
    ? row.sources.flatMap((s: unknown) => {
        const parsed = MemorySource.safeParse(s);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const confidence =
    typeof row.confidence === 'number' && Number.isFinite(row.confidence)
      ? Math.min(1, Math.max(0, row.confidence))
      : null;
  return {
    id: row.id,
    scope: row.scope,
    kind: row.kind,
    content: row.content.slice(0, MEMORY_CONTENT_MAX),
    confidence,
    sources,
    updated_at: row.updatedAt.toISOString(),
  };
}
