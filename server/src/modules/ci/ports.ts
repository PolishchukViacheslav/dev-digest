import { CiMemoryEntry, CiInstallation, CiRun } from '@devdigest/shared';

/**
 * Ports for the CI module.
 * These interfaces define dependencies that are injected via wiring.ts.
 */

export interface CiRepoRef {
  id: string;
  fullName: string;
  defaultBranch: string;
}

export interface CiStore {
  /**
   * Find a repository in the workspace by its full name (owner/name).
   * Returns the repo id, full name, and default branch.
   * Returns null if the repo is not imported in this workspace.
   */
  findRepoByFullName(workspaceId: string, fullName: string): Promise<CiRepoRef | null>;

  /**
   * Get memory entries for export (repo + global scoped, team excluded).
   * Returns entries sorted by updated_at descending (newest first).
   */
  memoryForExport(workspaceId: string, repoId: string): Promise<CiMemoryEntry[]>;

  /**
   * Get a CI installation by agent id and repo.
   */
  getInstallation(workspaceId: string, agentId: string, repo: string): Promise<CiInstallation | null>;

  /**
   * List all installations for an agent.
   */
  listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]>;

  /**
   * Upsert a CI installation.
   * Returns the installation record.
   */
  upsertInstallation(
    workspaceId: string,
    installation: Omit<CiInstallation, 'id' | 'installed_at' | 'update_available' | 'runs_ingested' | 'last_run'>,
  ): Promise<CiInstallation>;

  /**
   * Update the status of a CI installation (e.g., pr_open → active).
   */
  updateInstallationStatus(
    workspaceId: string,
    installationId: string,
    status: 'pr_open' | 'active' | 'pr_closed' | 'manual',
  ): Promise<void>;

  /**
   * Get all GitHub run IDs already ingested for a workspace.
   * Used to skip duplicate runs.
   */
  knownRunIds(workspaceId: string): Promise<Set<number>>;

  /**
   * Store a CI run record (agent_runs + run_traces + ci_runs in one transaction).
   * Returns 'inserted' if successful, 'duplicate' if the run already exists (by github_run_id).
   */
  ingestRun(
    workspaceId: string,
    agentId: string,
    record: {
      agentRunInsert: {
        source: 'ci';
        status: 'done' | 'failed';
        ranAt: Date;
        error: string | null;
      };
      runTrace: any;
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
      githubRunId: number;
      runAttempt: number;
      repo: string;
      headSha: string;
    },
  ): Promise<'inserted' | 'duplicate'>;

  /**
   * List CI runs for a workspace with optional filters.
   * Returns up to 200 newest first, with agent name resolved.
   */
  listRuns(
    workspaceId: string,
    filter?: {
      days?: 7 | 30 | 90;
      agentId?: string;
      repo?: string;
      status?: string;
      source?: string;
      limit?: number;
    },
  ): Promise<
    Array<
      CiRun & {
        agent_name: string | null;
      }
    >
  >;

  /**
   * Get the last CI run for an installation (for status display).
   * Returns { status, ran_at } or null.
   */
  lastRunForInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<{ status: string; ran_at: string } | null>;
}

export interface CiAgentSource {
  /**
   * Get an agent by id in the workspace.
   */
  getAgent(
    workspaceId: string,
    agentId: string,
  ): Promise<{
    id: string;
    name: string;
    provider: string;
    model: string;
    systemPrompt: string;
    ciFailOn: string;
    version: number;
  } | null>;

  /**
   * Get enabled skills for an agent in order.
   * Returns an array of { slug, name, body }.
   */
  linkedSkills(agentId: string): Promise<
    Array<{
      slug: string;
      name: string;
      body: string;
    }>
  >;
}

export interface RunnerBundleSource {
  /**
   * List the runner bundle contents.
   * Returns { path: string, size: number } for each file.
   */
  list(): Promise<Array<{ path: string; size: number }>>;

  /**
   * Read the runner bundle contents as a Buffer.
   * Returns null if the bundle is missing.
   */
  read(): Promise<Buffer | null>;
}

export interface ShellSyntaxCheck {
  /**
   * Check bash/sh syntax of a script.
   * Returns { valid: true } or { valid: false, reason: string }.
   */
  check(script: string): Promise<{ valid: true } | { valid: false; reason: string }>;
}

export interface CiLogger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
}
