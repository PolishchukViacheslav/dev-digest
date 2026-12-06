import type {
  BlastRadiusResponse,
  FeatureModelChoice,
  GitHubClient,
  LLMProvider,
  PrBriefRecord,
  PrIntentState,
  Provider,
  RepoRef,
} from '@devdigest/shared';

/** The PR the brief is generated for (tenant-scoped read). */
export interface BriefPull {
  id: string;
  workspaceId: string;
  repoId: string;
  repo: RepoRef;
  number: number;
  title: string;
  body: string | null;
  base: string;
  branch: string;
  headSha: string;
  filesCount: number;
}

export interface BriefPrFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** What one GitHub detail fetch yields: PR facts and the matching file list. */
export interface BriefPullSnapshot {
  title: string;
  body: string | null;
  headSha: string;
  additions: number;
  deletions: number;
  filesCount: number;
  files: BriefPrFile[];
}

/** The newest review row of a PR, any agent (banner source). */
export interface BriefLatestReview {
  id: string;
  agentId: string | null;
  verdict: string | null;
  model: string | null;
  createdAt: string;
}

/** Persistence port of the brief module (pull_requests / repos / pr_files / reviews / pr_brief). */
export interface BriefStore {
  getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined>;
  getPrFiles(prId: string): Promise<BriefPrFile[]>;
  /**
   * ONE transaction: replaces `pr_files` and updates title, body, head_sha, files_count,
   * additions and deletions together, so the SHA never lands with the old file list.
   */
  refreshPull(prId: string, snapshot: BriefPullSnapshot): Promise<void>;
  /** null when absent, stored in an older shape (fails `safeParse`), or not in this workspace. */
  getBrief(workspaceId: string, prId: string): Promise<PrBriefRecord | null>;
  /** Upsert (one row per PR). */
  saveBrief(prId: string, record: PrBriefRecord): Promise<void>;
  /** Newest `reviews` row by created_at across agents (rows exist only for completed runs). */
  getLatestReview(workspaceId: string, prId: string): Promise<BriefLatestReview | null>;
}

export interface BriefIntentReader {
  get(workspaceId: string, prId: string): Promise<PrIntentState>;
}

export interface BriefBlastReader {
  getForPull(workspaceId: string, prId: string): Promise<BlastRadiusResponse>;
}

export type BriefDocumentRead =
  | { ok: true; text: string }
  | { ok: false; reason: 'not_found' | 'unreadable' | 'no_clone' };

/** Documents attached to agents (Project Context); null when none are attached or no clone exists. */
export interface BriefDocsSource {
  attachedPathsByAgent(
    workspaceId: string,
    repoId: string,
  ): Promise<{ agentId: string; agentName: string; paths: string[] }[] | null>;
  readDocument(workspaceId: string, repoId: string, path: string): Promise<BriefDocumentRead>;
}

export interface BriefCallContext {
  correlationId: string;
  logger?: { info: (obj: unknown, msg?: string) => void; warn?: (obj: unknown, msg?: string) => void };
}

export interface BriefServiceDeps {
  store: BriefStore;
  intent: BriefIntentReader;
  blast: BriefBlastReader;
  docs: BriefDocsSource;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  /** Throws ConfigError when the provider has no key. */
  getLlm: (provider: Provider) => Promise<LLMProvider>;
  /** Throws when no GitHub token is configured — generate falls back to the stored files. */
  getGitHub: () => Promise<GitHubClient>;
  /** AppConfig.promptLogVerbose */
  verbose: boolean;
}
