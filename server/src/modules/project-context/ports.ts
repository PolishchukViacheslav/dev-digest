import type { ProjectDocStatus } from '@devdigest/shared';

/** Outcome of reading one repo-relative path off a clone. */
export type CloneReadStatus = 'ok' | 'missing' | 'too_large' | 'unreadable';

export interface CloneReadResult {
  status: CloneReadStatus;
  /** Decoded text, only when `status` is `ok`. */
  content: string | null;
}

export interface CloneDocListing {
  /** False when the clone root does not exist (never cloned). */
  cloned: boolean;
  /** Every matching file, including the ones beyond `limit`. */
  total: number;
  /** True when the directory walk hit its entry cap, so `total` is a lower bound. */
  walkTruncated?: boolean;
  /** The first `limit` matches in path order; the text is dropped, only its token estimate stays. */
  docs: { path: string; status: ProjectDocStatus; tokens: number | null }[];
}

export interface CloneDocListOptions {
  /** Decides, from a `/`-separated repo-relative path, whether a file is a document. */
  match: (rel: string) => boolean;
  /** Directory names pruned anywhere in the tree. */
  excludeDirs: readonly string[];
  limit: number;
  /** Directory entries visited before the walk gives up; default is the module cap. */
  maxEntries?: number;
}

/**
 * Strict reader of documents inside a cloned repository. A clone is untrusted:
 * a path is readable only when no symlink lies on it, it is a regular file of
 * at most 2 MB and its bytes are valid UTF-8.
 */
export interface CloneDocReader {
  list(cloneRoot: string, opts: CloneDocListOptions): Promise<CloneDocListing>;
  read(cloneRoot: string, rel: string): Promise<CloneReadResult>;
  /** Same verdict as `read` without handing the text back (attach-time validation). */
  check(cloneRoot: string, rel: string): Promise<CloneReadStatus>;
}

/** The repo facts this module needs; the store scopes the lookup by workspace. */
export interface ProjectContextRepo {
  id: string;
  /** Absolute path of the clone, `null` while the repo has never been cloned. */
  clonePath: string | null;
}

export interface RepoLookup {
  findRepo(workspaceId: string, repoId: string): Promise<ProjectContextRepo | undefined>;
}

/** Who attaches what, for the `used_by` counts. Structurally the domain's `UsageSnapshot`. */
export interface UsageReader {
  snapshot(workspaceId: string): Promise<{
    agents: readonly { id: string; paths: readonly string[] }[];
    skills: readonly { id: string; enabled: boolean; paths: readonly string[] }[];
    links: readonly { agentId: string; skillId: string }[];
  }>;
}

/** An agent's own attachments plus the skills linked to it, in `agent_skills.order`. */
export interface AgentAttachmentContext {
  paths: string[];
  skills: { id: string; name: string; enabled: boolean; paths: string[] }[];
}

/**
 * Persistence of attached document paths. Every lookup is scoped by workspace and
 * answers `undefined` when the agent/skill is not there (or belongs to another workspace).
 */
export interface AttachmentStore {
  getAgentPaths(workspaceId: string, agentId: string): Promise<string[] | undefined>;
  /** Replaces the list; `false` when the agent was not found. */
  setAgentPaths(workspaceId: string, agentId: string, paths: readonly string[]): Promise<boolean>;
  getSkillPaths(workspaceId: string, skillId: string): Promise<string[] | undefined>;
  setSkillPaths(workspaceId: string, skillId: string, paths: readonly string[]): Promise<boolean>;
  agentContext(workspaceId: string, agentId: string): Promise<AgentAttachmentContext | undefined>;
  usageSnapshot: UsageReader['snapshot'];
}

/** Attach-time path check; satisfied by `ProjectContextService.validatePaths`. */
export interface AttachPathValidator {
  validatePaths(
    workspaceId: string,
    repoId: string,
    paths: readonly string[],
  ): Promise<{ path: string; reason: string }[]>;
}
