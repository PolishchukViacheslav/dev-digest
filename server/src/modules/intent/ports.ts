import type {
  FeatureModelChoice,
  GitClient,
  GitHubClient,
  LLMProvider,
  PrIntent,
  Provider,
  RepoRef,
  WebFetchClient,
} from '@devdigest/shared';

/** The PR snapshot the intent is derived from (tenant-scoped read). */
export interface IntentPull {
  id: string;
  workspaceId: string;
  number: number;
  title: string;
  body: string | null;
  base: string;
  headSha: string;
  repo: RepoRef;
}

export interface IntentPrFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** Persistence port of the intent module (pull_requests / repos / pr_files / pr_intent). */
export interface IntentStore {
  getPull(workspaceId: string, prId: string): Promise<IntentPull | undefined>;
  getPrFiles(prId: string): Promise<IntentPrFile[]>;
  refreshPullSnapshot(prId: string, s: { title: string; body: string | null; headSha: string }): Promise<void>;
  getIntent(prId: string): Promise<PrIntent | undefined>;
  /** Upsert (one row per PR). */
  saveIntent(prId: string, intent: PrIntent): Promise<void>;
}

export interface IntentServiceDeps {
  store: IntentStore;
  /** Settings → Feature Models `review_intent` (workspace override or registry default). */
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  /** Throws ConfigError when the provider has no key. */
  getLlm: (provider: Provider) => Promise<LLMProvider>;
  /** Throws when no GitHub token is configured — callers degrade. */
  getGitHub: () => Promise<GitHubClient>;
  git: GitClient;
  web: WebFetchClient;
  /** AppConfig.promptLogVerbose */
  verbose: boolean;
}
