import { MAX_LISTED_PROJECT_DOCS, type ProjectDocContent, type ProjectDocList } from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { estimateTokens } from '../../platform/prompt.js';
import { EXCLUDED_DOC_DIRS } from './constants.js';
import { buildDocList, countUsedBy, docTypeOf, matchesDocPattern } from './domain.js';
import type { CloneDocReader, CloneReadStatus, ProjectContextRepo, RepoLookup, UsageReader } from './ports.js';

export interface ProjectContextDeps {
  repos: RepoLookup;
  reader: CloneDocReader;
  usage: UsageReader;
  /** The configured document glob. */
  pattern: string;
}

/** One path that cannot be attached, with the reader's verdict. */
export interface AttachPathProblem {
  path: string;
  reason: 'not_a_document' | CloneReadStatus;
}

/** Lists and previews the documents of a repo's clone. The clone is re-read on every call. */
export class ProjectContextService {
  constructor(private readonly deps: ProjectContextDeps) {}

  async listDocs(workspaceId: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const { pattern } = this.deps;
    if (!repo.clonePath) {
      return buildDocList({ repoId, pattern, cloned: false, docs: [] });
    }
    const [listing, snapshot] = await Promise.all([
      this.deps.reader.list(repo.clonePath, {
        match: (rel) => matchesDocPattern(rel, pattern),
        excludeDirs: EXCLUDED_DOC_DIRS,
        limit: MAX_LISTED_PROJECT_DOCS,
      }),
      this.deps.usage.snapshot(workspaceId),
    ]);
    return buildDocList({
      repoId,
      pattern,
      cloned: listing.cloned,
      total: listing.total,
      docs: listing.docs,
      usedBy: countUsedBy(snapshot),
    });
  }

  async getDocContent(workspaceId: string, repoId: string, path: string): Promise<ProjectDocContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!matchesDocPattern(path, this.deps.pattern)) {
      throw new ValidationError('Path is not a project document');
    }
    if (!repo.clonePath) throw new NotFoundError('Repository has not been cloned');
    const res = await this.deps.reader.read(repo.clonePath, path);
    if (res.status === 'missing') throw new NotFoundError('Document not found');
    if (res.status === 'too_large') throw new ValidationError('Document is larger than 2 MB');
    if (res.status !== 'ok' || res.content === null) throw new ValidationError('Document cannot be read');
    return { path, type: docTypeOf(path), tokens: estimateTokens(res.content), content: res.content };
  }

  /**
   * Attach-time check: tenant-checks the repo, then returns every path that is
   * not a document or that the strict reader refuses (symlink, oversize,
   * non-UTF-8, missing). Empty list = all paths attachable. Reads nothing back.
   */
  async validatePaths(workspaceId: string, repoId: string, paths: readonly string[]): Promise<AttachPathProblem[]> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const problems: AttachPathProblem[] = [];
    for (const path of paths) {
      if (!matchesDocPattern(path, this.deps.pattern)) {
        problems.push({ path, reason: 'not_a_document' });
        continue;
      }
      const status = repo.clonePath ? await this.deps.reader.check(repo.clonePath, path) : 'missing';
      if (status !== 'ok') problems.push({ path, reason: status });
    }
    return problems;
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ProjectContextRepo> {
    const repo = await this.deps.repos.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }
}
