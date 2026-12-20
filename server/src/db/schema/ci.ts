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

/** One finding summary kept on a CI run (≤ 50 per run, from the result artifact). */
export interface CiRunFindingRow {
  severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION';
  category: string;
  title: string;
  file: string;
  start_line: number | null;
  end_line: number | null;
}

/**
 * One agent exported to one repository's CI. One installation per (workspace, repo): one agent and
 * one target per repository. Deleting the agent removes its installation; its CI runs stay.
 */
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
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniq: uniqueIndex('ci_installations_workspace_repo').on(table.workspaceId, table.repo),
    agentIdx: index('ci_installations_agent_idx').on(table.agentId),
  }),
);

/**
 * CI details of one ingested GitHub Actions run. The run itself (cost, tokens, duration, model,
 * provider) is an `agent_runs` row with source `ci`; this row adds what only CI has.
 */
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
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, { onDelete: 'set null' }),
    githubRunId: bigint('github_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    repo: text('repo').notNull(),
    prNumber: integer('pr_number').notNull(),
    prTitle: text('pr_title').notNull().default(''),
    headSha: text('head_sha').notNull(),
    /** Start time of the workflow run (from the GitHub API), not the ingest time. */
    ranAt: timestamp('ran_at', { withTimezone: true }).notNull(),
    status: text('status', { enum: ['succeeded', 'no_findings', 'failed'] }).notNull(),
    errorKind: text('error_kind'),
    verdict: text('verdict'),
    gateTriggered: boolean('gate_triggered'),
    critical: integer('critical').notNull().default(0),
    warning: integer('warning').notNull().default(0),
    suggestion: integer('suggestion').notNull().default(0),
    findings: jsonb('findings').$type<CiRunFindingRow[]>().notNull().default([]),
    /** The Actions run link, taken from the GitHub API (never from the artifact). */
    githubUrl: text('github_url').notNull(),
    source: text('source', { enum: ['gha'] }).notNull().default('gha'),
  },
  (table) => ({
    uniq: uniqueIndex('ci_runs_workspace_github_run_id').on(table.workspaceId, table.githubRunId),
    agentRunUniq: uniqueIndex('ci_runs_agent_run_id').on(table.agentRunId),
    idx: index('ci_runs_workspace_ran_at').on(table.workspaceId, table.ranAt),
    installationIdx: index('ci_runs_installation_ran_at').on(table.ciInstallationId, table.ranAt),
  }),
);
