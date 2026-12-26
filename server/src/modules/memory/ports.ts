import type {
  MemoryEntry,
  MemoryEvent,
  MemoryKind,
  MemoryScope,
  MemorySource,
} from '@devdigest/shared';

/** A new entry to store. `id` is set when the caller needs it before the insert (curator merges). */
export interface NewMemory {
  id?: string;
  workspaceId: string;
  /** Set only for `repo` scope. */
  repoId: string | null;
  scope: MemoryScope;
  kind: MemoryKind;
  content: string;
  confidence: number;
  sources: MemorySource[];
  /** The finding the entry was learned from; null for merged entries. */
  findingId: string | null;
  history: MemoryEvent[];
}

/** Fields an edit may change; `repoId` follows the scope. */
export interface MemoryPatch {
  content?: string;
  kind?: MemoryKind;
  scope?: MemoryScope;
  confidence?: number;
  repoId?: string | null;
}

/** One transactional curator step: optionally insert a merged entry, then archive its originals. */
export interface CuratorStep {
  insert?: NewMemory & { id: string };
  archive: { ids: string[]; event: MemoryEvent };
}

export interface CuratorPlan {
  steps: CuratorStep[];
}

/**
 * Persistence port of the memory module. Every method is scoped to a workspace and returns
 * contract types, never rows (R4).
 */
export interface MemoryStore {
  insert(entry: NewMemory): Promise<MemoryEntry>;
  /** The ACTIVE entry learned from this finding, if any. */
  findActiveByFinding(workspaceId: string, findingId: string): Promise<MemoryEntry | undefined>;
  /** Active entries, plus archived ones when `includeArchived`. */
  list(workspaceId: string, opts: { includeArchived: boolean }): Promise<MemoryEntry[]>;
  /** Active entries whose scope covers the repository (its own `repo` entries, and every global / team one). */
  listActiveCovering(workspaceId: string, repoId: string): Promise<MemoryEntry[]>;
  getById(workspaceId: string, id: string): Promise<MemoryEntry | undefined>;
  /** Applies the patch, appends the event and bumps `updated_at` to the event time. */
  update(workspaceId: string, id: string, patch: MemoryPatch, event: MemoryEvent): Promise<MemoryEntry | undefined>;
  /** Archives the ACTIVE entries among `ids`, appending the event; returns the entries it archived. */
  archive(workspaceId: string, ids: string[], event: MemoryEvent): Promise<MemoryEntry[]>;
  /** Returns an ARCHIVED entry to active with its content unchanged; undefined when it is not archived. */
  restore(workspaceId: string, id: string, event: MemoryEvent): Promise<MemoryEntry | undefined>;
  /** Sets `last_used_at` only: it does not count as a change of the entry. */
  markUsed(workspaceId: string, ids: string[], at: Date): Promise<void>;
  /** Runs every step in one transaction. */
  applyCurator(workspaceId: string, plan: CuratorPlan): Promise<void>;
  /** The time of the newest event written by an applied curator run; null when it never ran. */
  lastCuratedAt(workspaceId: string): Promise<string | null>;
}

/** Embeds texts in one call; null when no embedder is available. Failures are caught by the adapter. */
export type EmbedPort = (texts: string[]) => Promise<number[][] | null>;

export interface Clock {
  now(): Date;
}

export interface MemoryServiceDeps {
  store: MemoryStore;
  embed: EmbedPort;
  clock: Clock;
  /** Secret redaction for memory content (MAR-AC24). */
  redact: (text: string) => string;
  estimateTokens: (text: string) => number;
  newId: () => string;
}
