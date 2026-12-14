// server/src/modules/eval/mapper.ts — row -> contract mapping, used only by repository.ts (R4).
import { z } from 'zod';
import {
  EvalCaseResult,
  EvalCaseSource,
  EvalConfigSnapshot,
  EvalExpectation,
  EvalFrozenInput,
  EvalMetrics,
  Provider,
} from '@devdigest/shared';
import type { EvalCase, EvalCaseSummary, EvalRunSummary } from '@devdigest/shared';
import type * as t from '../../db/schema.js';
import type { RunCaseRef, StoredCaseRunResult, StoredEvalRun } from './ports.js';

export type EvalCaseRow = typeof t.evalCases.$inferSelect;
export type EvalRunRow = typeof t.evalRuns.$inferSelect;

const RunCaseRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  expectation: EvalExpectation,
  fingerprint: z.string(),
});

export function toEvalCaseSummary(row: EvalCaseRow): EvalCaseSummary {
  return {
    id: row.id,
    agent_id: row.agentId,
    skill_id: row.skillId,
    name: row.name,
    expectation: EvalExpectation.parse(row.expectation),
    source: row.source === null ? null : EvalCaseSource.parse(row.source),
    notes: row.notes,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    last_result: null,
  };
}

export function toEvalCase(row: EvalCaseRow): EvalCase {
  return { ...toEvalCaseSummary(row), input: EvalFrozenInput.parse(row.input) };
}

export function toEvalRunSummary(row: EvalRunRow): EvalRunSummary {
  return {
    id: row.id,
    agent_id: row.agentId,
    agent_name: row.agentName,
    status: row.status,
    error: row.error,
    started_at: row.startedAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    progress: { done: row.progressDone, total: row.progressTotal },
    agent_version: row.agentVersion,
    provider: Provider.parse(row.provider),
    model: row.model,
    dataset: {
      version: row.datasetVersion,
      short: row.datasetVersion.slice(0, 8),
      cases: row.progressTotal,
    },
    metrics: row.metrics === null ? null : EvalMetrics.parse(row.metrics),
    cost_usd: row.costUsd,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    duration_ms: row.durationMs,
  };
}

export function toStoredEvalRun(row: EvalRunRow): StoredEvalRun {
  const cases: RunCaseRef[] = z.array(RunCaseRefSchema).parse(row.cases);
  return {
    kind: row.kind,
    summary: toEvalRunSummary(row),
    config: EvalConfigSnapshot.parse(row.config),
    cases,
    results: z.array(EvalCaseResult).parse(row.results),
  };
}

/** The single result of a finished `case` run. */
export function toStoredCaseRunResult(row: Pick<EvalRunRow, 'id' | 'startedAt' | 'finishedAt' | 'results'>): StoredCaseRunResult | null {
  const [result] = z.array(EvalCaseResult).parse(row.results);
  if (!result) return null;
  return { runId: row.id, finishedAt: (row.finishedAt ?? row.startedAt).toISOString(), result };
}
