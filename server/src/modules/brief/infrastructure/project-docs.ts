import type { BriefDocsSource, BriefDocumentRead } from '../ports.js';

/**
 * Structural view of Project Context's public facade (`container.projectContext`) plus the
 * enabled-agent list. Declared here so the brief never imports another module's internals (R8).
 */
export interface ProjectDocsDeps {
  /** Enabled reviewer agents of the workspace. */
  listEnabled(workspaceId: string): Promise<{ id: string; name: string }[]>;
  /** Document paths of the given agents for a repo (agent paths, then enabled-skill paths). */
  resolveDocsForAgents(workspaceId: string, agentIds: string[], repoId: string): Promise<string[]>;
  /** Contained read of paths from the repo's default-branch clone. */
  readDocs(
    workspaceId: string,
    repoId: string,
    paths: readonly string[],
  ): Promise<{ path: string; content: string | null; status: string; tokens: number }[]>;
}

/**
 * Documents attached to the workspace's ENABLED reviewer agents, read from the default-branch
 * clone (never the PR head). Any failure of the facade degrades to `null` ("no documents attached").
 */
export class ProjectContextDocsSource implements BriefDocsSource {
  constructor(private readonly deps: ProjectDocsDeps) {}

  async attachedPathsByAgent(workspaceId: string, repoId: string) {
    try {
      const agents = await this.deps.listEnabled(workspaceId);
      const out: { agentId: string; agentName: string; paths: string[] }[] = [];
      for (const agent of agents) {
        const paths = await this.deps.resolveDocsForAgents(workspaceId, [agent.id], repoId);
        if (paths.length > 0) out.push({ agentId: agent.id, agentName: agent.name, paths });
      }
      return out.length > 0 ? out : null;
    } catch {
      return null;
    }
  }

  async readDocument(workspaceId: string, repoId: string, path: string): Promise<BriefDocumentRead> {
    const [read] = await this.deps.readDocs(workspaceId, repoId, [path]);
    if (!read) return { ok: false, reason: 'unreadable' };
    if (read.status === 'skipped_missing') return { ok: false, reason: 'not_found' };
    if ((read.status === 'used' || read.status === 'truncated') && read.content !== null) {
      return { ok: true, text: read.content };
    }
    // `unreadable`, `over_budget` or an unknown status: named as unreadable.
    return { ok: false, reason: 'unreadable' };
  }
}
