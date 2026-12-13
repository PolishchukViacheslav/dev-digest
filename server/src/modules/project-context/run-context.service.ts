import { PROJECT_CONTEXT_TOKEN_BUDGET } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { applyBudget, formatRunLogLine, matchesDocPattern, resolveRunPaths, type BudgetRead } from './domain.js';
import type { AttachmentStore, CloneDocReader, RepoLookup } from './ports.js';
import type {
  ProjectContextFacade,
  ProjectDocRead,
  RunContext,
  RunContextInput,
} from './types.js';

/** Most distinct document paths one run (or one facade call) resolves. */
export const MAX_RUN_DOC_PATHS = 100;

export interface RunContextDeps {
  attachments: Pick<AttachmentStore, 'agentContext'>;
  repos: RepoLookup;
  reader: CloneDocReader;
  /** The configured document glob. */
  pattern: string;
}

const EMPTY: RunContext = { docs: [], specsRead: [], logLine: null, capLogLine: null };

/** Run-time resolution of attached documents; the review executor and other modules go through it. */
export class RunContextService implements ProjectContextFacade {
  constructor(private readonly deps: RunContextDeps) {}

  async resolveForRun(input: RunContextInput): Promise<RunContext> {
    let resolved: { paths: string[]; dropped: number };
    try {
      resolved = await this.pathsFor(input.workspaceId, [input.agentId]);
    } catch (err) {
      return { ...EMPTY, logLine: unreadableLine(err) };
    }
    const { paths, dropped } = resolved;
    if (paths.length === 0) return EMPTY;
    const { injected, specsRead } = await this.readAndBudget(input.clonePath, paths);
    return {
      docs: injected,
      specsRead,
      logLine: formatRunLogLine(specsRead),
      capLogLine: capLine(dropped),
    };
  }

  async resolveDocsForAgents(workspaceId: string, agentIds: string[], _repoId: string): Promise<string[]> {
    return (await this.pathsFor(workspaceId, agentIds)).paths;
  }

  async readDocs(workspaceId: string, repoId: string, paths: readonly string[]): Promise<ProjectDocRead[]> {
    const repo = await this.deps.repos.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    const distinct = [...new Set(paths)];
    const { injected, specsRead } = await this.readAndBudget(repo.clonePath, distinct);
    const text = new Map(injected.map((d) => [d.path, d.content]));
    return specsRead.map((s) => ({
      path: s.path,
      content: text.get(s.path) ?? null,
      status: s.status,
      tokens: s.tokens,
    }));
  }

  /** Distinct paths of the agents in order, agent paths before skill paths, cut at the cap. */
  private async pathsFor(
    workspaceId: string,
    agentIds: readonly string[],
  ): Promise<{ paths: string[]; dropped: number }> {
    const seen = new Set<string>();
    const all: string[] = [];
    for (const agentId of agentIds) {
      const ctx = await this.deps.attachments.agentContext(workspaceId, agentId);
      if (!ctx) continue;
      for (const { path } of resolveRunPaths(ctx.paths, ctx.skills)) {
        if (seen.has(path)) continue;
        seen.add(path);
        all.push(path);
      }
    }
    return { paths: all.slice(0, MAX_RUN_DOC_PATHS), dropped: Math.max(0, all.length - MAX_RUN_DOC_PATHS) };
  }

  private async readAndBudget(clonePath: string | null, paths: readonly string[]) {
    const reads: BudgetRead[] = [];
    for (const path of paths) reads.push(await this.readOne(clonePath, path));
    return applyBudget(reads, PROJECT_CONTEXT_TOKEN_BUDGET);
  }

  /** Never throws: any failure is a skipped document. */
  private async readOne(clonePath: string | null, path: string): Promise<BudgetRead> {
    if (!clonePath) return { path, status: 'missing', content: null };
    if (!matchesDocPattern(path, this.deps.pattern)) return { path, status: 'unreadable', content: null };
    try {
      const res = await this.deps.reader.read(clonePath, path);
      if (res.status === 'ok' && res.content !== null) return { path, status: 'ok', content: res.content };
      return { path, status: res.status === 'missing' ? 'missing' : 'unreadable', content: null };
    } catch {
      return { path, status: 'unreadable', content: null };
    }
  }
}

function unreadableLine(err: unknown): string {
  const reason = (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').slice(0, 120);
  return `project context: attachments could not be read — ${reason}`;
}

function capLine(dropped: number): string | null {
  return dropped > 0
    ? `project context: ${dropped} path(s) over the ${MAX_RUN_DOC_PATHS}-path cap — not read`
    : null;
}

