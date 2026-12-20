import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  bigint,
  boolean,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { agents } from './agents';
import { workspaces } from './core';
import { agentRuns } from './runs';

export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    status: text('status', { enum: ['pr_open', 'active', 'pr_closed', 'manual'] }).notNull().default('pr_open'),
    manifestPath: text('manifest_path').notNull(),
    manifestVersion: integer('manifest_version').notNull(),
    ciFileVersion: text('ci_file_version').notNull(),
    setupPrUrl: text('setup_pr_url'),
    setupPrNumber: integer('setup_pr_number'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    uniq: uniqueIndex('ci_installations_workspace_repo').on(table.workspaceId, table.repo),
  }),
);

export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentRunId: uuid('agent_run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    githubRunId: bigint('github_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    repo: text('repo'),
    headSha: text('head_sha').notNull(),
    prTitle: text('pr_title').notNull().default(''),
    verdict: text('verdict'),
    errorKind: text('error_kind'),
    gateTriggered: boolean('gate_triggered'),
    critical: integer('critical').notNull().default(0),
    warning: integer('warning').notNull().default(0),
    suggestion: integer('suggestion').notNull().default(0),
    findings: jsonb('findings').notNull().default([]),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    uniq: uniqueIndex('ci_runs_workspace_github_run_id').on(table.workspaceId, table.githubRunId),
    idx: index('ci_runs_workspace_ran_at').on(table.workspaceId, table.ranAt),
  }),
);
