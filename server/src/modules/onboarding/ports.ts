import type { FeatureModelChoice, LLMProvider, OnboardingTour, Provider } from '@devdigest/shared';
import type { RepoIntel } from '../repo-intel/types.js';

/**
 * The slice of the repo-intel facade the facts collector reads (R8: through the module's public
 * `types.ts`, as `blast/ports.ts` does).
 */
export type OnboardingIndex = Pick<
  RepoIntel,
  'getIndexState' | 'getRankedFiles' | 'getCriticalPaths' | 'getSymbolsInFiles' | 'getRepoFileFacts'
>;

/**
 * Targeted, contained reads of the default-branch clone. Every method refuses paths that escape
 * the clone and never throws; `read` returns `null` for "missing, escaping, too big, unreadable".
 */
export interface OnboardingCloneReader {
  exists(clonePath: string): Promise<boolean>;
  read(clonePath: string, rel: string): Promise<string | null>;
  /** Presence of a regular file inside the clone. Never reads the content. */
  isFile(clonePath: string, rel: string): Promise<boolean>;
}

/** The repo row the tour reads (tenancy-checked by `OnboardingStore.getRepo`). */
export interface OnboardingRepo {
  id: string;
  workspaceId: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  clonePath: string | null;
}

/** Persistence port of the onboarding module (repos read, `onboarding` row: one tour per repo). */
export interface OnboardingStore {
  /** undefined when the repo is absent or belongs to another workspace. */
  getRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo | undefined>;
  /** null when absent or stored in an older shape (fails `safeParse`). Callers check tenancy via `getRepo`. */
  getTour(repoId: string): Promise<OnboardingTour | null>;
  /** Upsert on repo_id; `generated_at` column = `tour.generated_at`. */
  saveTour(repoId: string, tour: OnboardingTour): Promise<void>;
}

/** Per-request context of a generation (correlation id and the request logger). */
export interface OnboardingCallContext {
  correlationId: string;
  logger?: { info: (obj: unknown, msg?: string) => void };
}

export interface OnboardingServiceDeps {
  store: OnboardingStore;
  index: OnboardingIndex;
  clone: OnboardingCloneReader;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  /** Throws ConfigError when the provider has no key. */
  getLlm: (provider: Provider) => Promise<LLMProvider>;
  /** AppConfig.promptLogVerbose */
  verbose: boolean;
}
