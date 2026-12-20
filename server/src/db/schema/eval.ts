import { sql } from 'drizzle-orm';
import {
  check,
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { pullRequests } from './pulls';

// ============================================================ Eval / Conformance / Compose

/**
 * Eval cases owned by an agent (agent_id) or a skill (skill_id); exactly one is set. No FK on
 * agent_id / skill_id / source_finding_id: a case outlives its owner, finding, review and PR (frozen input
 * lives on the case itself).
 * jsonb shapes mirror the EvalExpectation / EvalFrozenInput / EvalCaseSource
 * contracts; typed locally because drizzle-kit loads this file outside the TS
 * path aliases (cannot import @devdigest/shared).
 */
export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id'),
    skillId: uuid('skill_id'),
    name: text('name').notNull(),
    expectation: jsonb('expectation').$type<unknown>().notNull(),
    input: jsonb('input').$type<unknown>().notNull(),
    source: jsonb('source').$type<unknown>(),
    sourceFindingId: uuid('source_finding_id'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // NULL source_finding_id (curated cases) stay distinct.
    uniqueIndex('eval_cases_agent_source_uq').on(t.agentId, t.sourceFindingId),
    index('eval_cases_ws_agent_idx').on(t.workspaceId, t.agentId),
    index('eval_cases_ws_skill_idx').on(t.workspaceId, t.skillId),
    check('eval_cases_one_owner_ck', sql`(${t.agentId} is null) <> (${t.skillId} is null)`),
  ],
);

/**
 * One eval run over a frozen snapshot of cases + config. `agent_id` is the executing agent; `skill_id` is set
 * when the run belongs to a skill's case set. `kind`: 'suite' = every case of the owner, 'case' = one saved
 * case (never listed in histories). `results` is appended per case with a single SQL statement (jsonb concat).
 */
export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id').notNull(),
    agentName: text('agent_name').notNull(),
    skillId: uuid('skill_id'),
    kind: text('kind', { enum: ['suite', 'case'] })
      .notNull()
      .default('suite'),
    status: text('status', { enum: ['running', 'completed', 'failed'] })
      .notNull()
      .default('running'),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    progressDone: integer('progress_done').notNull().default(0),
    progressTotal: integer('progress_total').notNull(),
    agentVersion: integer('agent_version').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    datasetVersion: text('dataset_version').notNull(),
    config: jsonb('config').$type<unknown>().notNull(),
    cases: jsonb('cases').$type<unknown>().notNull(),
    results: jsonb('results').$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    metrics: jsonb('metrics').$type<unknown>(),
    costUsd: doublePrecision('cost_usd'),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    durationMs: integer('duration_ms'),
  },
  (t) => [
    index('eval_runs_ws_agent_started_idx').on(t.workspaceId, t.agentId, t.startedAt.desc()),
    index('eval_runs_ws_skill_started_idx').on(t.workspaceId, t.skillId, t.startedAt.desc()),
    // Race-safe "1 running run per agent".
    uniqueIndex('eval_runs_one_running_uq')
      .on(t.agentId)
      .where(sql`${t.status} = 'running'`),
  ],
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
