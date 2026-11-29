import type {
  ConventionCandidate,
  ConventionStatus,
  FeatureModelChoice,
  LLMProvider,
  Provider,
} from '@devdigest/shared';
import type { SkillStore } from '../skills/ports.js';

/** The repo fields extraction needs. */
export interface ConventionRepo {
  id: string;
  fullName: string;
  clonePath: string | null;
}

/** A verified candidate, ready to store as `pending`. */
export interface NewConvention {
  rule: string;
  category: string | null;
  evidencePath: string;
  evidenceSnippet: string;
  evidenceStartLine: number;
  evidenceEndLine: number;
  confidence: number;
}

export interface ConventionUpdate {
  status?: ConventionStatus;
  rule?: string;
}

/** Persistence port for convention candidates. Every call is tenant-scoped. */
export interface ConventionStore {
  findRepo(workspaceId: string, repoId: string): Promise<ConventionRepo | undefined>;
  listByRepo(workspaceId: string, repoId: string): Promise<ConventionCandidate[]>;
  /**
   * Replace the repo's PENDING candidates with `fresh`, atomically. Accepted
   * and rejected candidates are decisions and survive a re-scan.
   */
  replacePending(workspaceId: string, repoId: string, fresh: NewConvention[]): Promise<void>;
  update(workspaceId: string, id: string, patch: ConventionUpdate): Promise<ConventionCandidate | undefined>;
}

/** The slice of the repo-intel facade extraction uses: ranked files, no tests/configs/migrations. */
export interface ConventionSampler {
  getConventionSamples(repoId: string, n: number): Promise<string[]>;
}

/** Reads a repo-relative file from a clone; null when missing, outside the clone, or too big. */
export interface CheckoutReader {
  read(cloneRoot: string, rel: string): Promise<string | null>;
}

export interface ConventionsServiceDeps {
  store: ConventionStore;
  sampler: ConventionSampler;
  checkout: CheckoutReader;
  /** Provider + model chosen for the `conventions` feature in Settings (or the registry default). */
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  getLLM: (provider: Provider) => Promise<LLMProvider>;
  skills: Pick<SkillStore, 'insert'>;
}
