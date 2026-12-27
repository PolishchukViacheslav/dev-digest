/**
 * Agent stats mapper — query rows → domain records (used only by the store, R4).
 */

import { z } from 'zod';
import type { CostSource } from '@devdigest/shared';
import type { StatsFinding, StatsRun, UsageCount } from './domain.js';

/** Numeric SQL values may arrive as strings (bigint, numeric); null stays null. */
export function toNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toDate(v: unknown): Date {
  return v instanceof Date ? v : new Date(String(v));
}

export interface RunRow {
  runId: string;
  agentId: string | null;
  source: 'local' | 'ci';
  status: string | null;
  repo: string | null;
  prNumber: unknown;
  model: string | null;
  costUsd: unknown;
  costSource: string | null;
  durationMs: unknown;
  tokensIn: unknown;
  tokensOut: unknown;
  findingsCount: unknown;
  ranAt: Date;
}

/** The stored source, or null for anything else (rows from before sources were recorded). */
export function toCostSource(v: unknown): CostSource | null {
  return v === 'provider' || v === 'estimate' ? v : null;
}

export function toStatsRun(row: RunRow): StatsRun {
  return {
    runId: row.runId,
    agentId: row.agentId,
    source: row.source,
    status: row.status ?? 'unknown',
    repo: row.repo,
    prNumber: toNumberOrNull(row.prNumber),
    model: row.model,
    costUsd: toNumberOrNull(row.costUsd),
    costSource: toCostSource(row.costSource),
    durationMs: toNumberOrNull(row.durationMs),
    tokensIn: toNumberOrNull(row.tokensIn),
    tokensOut: toNumberOrNull(row.tokensOut),
    findingsCount: toNumberOrNull(row.findingsCount),
    ranAt: toDate(row.ranAt),
  };
}

export interface StudioFindingRow {
  agentId: string | null;
  severity: string;
  category: string;
  at: Date;
  acceptedAt: Date | null;
  dismissedAt: Date | null;
}

export function toStudioFinding(row: StudioFindingRow): StatsFinding {
  return { ...row, source: 'studio' };
}

/** One element of `ci_runs.findings` (written from the CI artifact); only what stats need. */
const CiStoredFinding = z.object({ severity: z.string(), category: z.string() });

export interface CiFindingsRow {
  agentId: string | null;
  at: Date;
  findings: unknown;
}

/** Expand one CI run's stored findings; elements that do not parse are skipped. */
export function toCiFindings(row: CiFindingsRow): StatsFinding[] {
  if (!Array.isArray(row.findings)) return [];
  const out: StatsFinding[] = [];
  for (const raw of row.findings) {
    const parsed = CiStoredFinding.safeParse(raw);
    if (!parsed.success) continue;
    out.push({
      agentId: row.agentId,
      source: 'ci',
      severity: parsed.data.severity,
      category: parsed.data.category,
      at: toDate(row.at),
      acceptedAt: null,
      dismissedAt: null,
    });
  }
  return out;
}

export function toUsageCounts(rows: Iterable<Record<string, unknown>>): UsageCount[] {
  const out: UsageCount[] = [];
  for (const r of rows) {
    const label = typeof r.label === 'string' ? r.label.trim() : '';
    const runs = toNumberOrNull(r.runs) ?? 0;
    if (label !== '' && runs > 0) out.push({ label, runs });
  }
  return out;
}
