import type {
  CiInstallation,
  CiInstallationStatus,
  CiMemoryEntry,
  CiRun,
  CiRunStatus,
  GitHubClient,
} from '@devdigest/shared';
import type { IngestRecord } from './domain/ingest-record.js';

/**
 * Ports of the CI module. Implementations are built in wiring.ts.
 */

export interface CiRepoRef {
  id: string;
  fullName: string;
  defaultBranch: string;
}

/** The fields an installation is written with; the rest is derived on read. */
export type CiInstallationWrite = Pick<
  CiInstallation,
  | 'agent_id'
  | 'repo'
  | 'target_type'
  | 'status'
  | 'manifest_path'
  | 'manifest_version'
  | 'ci_file_version'
  | 'setup_pr_url'
  | 'setup_pr_number'
>;

/** The installation that serves a repository, with the name of its agent (for the "repo taken" message). */
export interface CiRepoInstallation {
  installation: CiInstallation;
  agentName: string;
}

export interface CiRunsFilter {
  days?: 7 | 30 | 90;
  agentId?: string;
  repo?: string;
  status?: CiRunStatus;
  source?: 'gha';
  /** ≤ 200; default 200. */
  limit?: number;
}

export interface CiStore {
  /** An imported repository of the workspace by `owner/name`, or null. */
  findRepoByFullName(workspaceId: string, fullName: string): Promise<CiRepoRef | null>;

  /**
   * Memory exported to `.devdigest/memory.jsonl` (decision Q4): every ACTIVE `repo`-scope entry of the
   * target repository plus every active `global` entry of the workspace; `team` and archived entries
   * excluded. Newest first, ≤ 200. What a public repository may receive is decided in the domain.
   */
  memoryForExport(workspaceId: string, repoId: string): Promise<CiMemoryEntry[]>;

  /** The installation serving `repo` in the workspace (any agent, any target), or null. */
  installationForRepo(workspaceId: string, repo: string): Promise<CiRepoInstallation | null>;

  /** Installations of one agent, with update_available, runs_ingested and last_run filled in. */
  listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]>;

  /** Every installation of the workspace with its agent name (the refresh walks them all). */
  listAllInstallations(workspaceId: string): Promise<CiRepoInstallation[]>;

  /**
   * Insert, or update the installation of (workspace, repo) when it belongs to the same agent.
   * Throws when another agent already serves the repository.
   */
  upsertInstallation(workspaceId: string, installation: CiInstallationWrite): Promise<CiInstallation>;

  updateInstallationStatus(workspaceId: string, installationId: string, status: CiInstallationStatus): Promise<void>;

  /** GitHub run ids already ingested in the workspace. */
  knownRunIds(workspaceId: string): Promise<Set<number>>;

  /**
   * Store one CI run atomically: agent run (source ci) + trace + CI details. Returns 'duplicate' and
   * writes nothing when the GitHub run was already ingested (also under a concurrent refresh).
   */
  ingestRun(
    workspaceId: string,
    input: { agentId: string; installationId: string; record: IngestRecord },
  ): Promise<'inserted' | 'duplicate'>;

  /** CI runs of the workspace, newest first, ≤ 200, every filter applied in the query. */
  listRuns(workspaceId: string, filter?: CiRunsFilter): Promise<CiRun[]>;
}

export interface CiAgent {
  id: string;
  name: string;
  provider: string;
  model: string;
  systemPrompt: string;
  strategy: string;
  ciFailOn: string;
  version: number;
}

export interface CiAgentSource {
  /** An agent of the workspace, or null. */
  getAgent(workspaceId: string, agentId: string): Promise<CiAgent | null>;

  /** The agent's enabled linked skills, in link order. */
  linkedSkills(agentId: string): Promise<Array<{ name: string; body: string }>>;
}

/** One file of the built runner, with its exact bytes. `path` is relative to the bundle root. */
export interface RunnerFile {
  path: string;
  bytes: Buffer;
}

export type RunnerBundleLoad = { ok: true; files: RunnerFile[] } | { ok: false; reason: string };

export interface RunnerBundleSource {
  /** Read the built runner (agent-runner/dist). Never returns an empty or partial bundle as ok. */
  load(): Promise<RunnerBundleLoad>;
}

export interface ShellSyntaxCheck {
  /** `bash -n` of a script. */
  check(script: string): Promise<{ valid: true } | { valid: false; reason: string }>;
}

/** The GitHub calls the CI module makes (a subset of the shared GitHubClient port). */
export type CiGitHub = Pick<
  GitHubClient,
  | 'findOpenPr'
  | 'commitFiles'
  | 'openPullRequest'
  | 'getPullRequestState'
  | 'listWorkflowRuns'
  | 'listRunArtifacts'
  | 'downloadArtifact'
  | 'getRepoVisibility'
>;

/** Resolves the GitHub client; rejects when no token is configured. */
export type CiGitHubFactory = () => Promise<CiGitHub> | CiGitHub;

export interface CiLogger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
}
