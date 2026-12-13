// server/src/modules/eval/infrastructure/diff-source.ts — EvalDiffSource over git, then pr_files (R8: structural deps).
import type { EvalDiffSource, EvalFinding } from '../ports.js';
import { extractFileDiff, withFileHeaders } from '../domain/fragment.js';

/** Structural slice of `c.git` and the stored PR files; wiring supplies the concrete functions. */
export interface DiffSourceDeps {
  gitDiff(repo: { owner: string; name: string }, base: string, head: string): Promise<{ raw: string }>;
  /** First non-null `pr_files.patch` for the path (hunks only), or null. */
  prFilePatch(prId: string, path: string): Promise<string | null>;
}

export class GitOrPatchDiffSource implements EvalDiffSource {
  constructor(private readonly deps: DiffSourceDeps) {}

  async fileDiff(finding: EvalFinding): Promise<string | null> {
    try {
      const diff = await this.deps.gitDiff(
        { owner: finding.repo.owner, name: finding.repo.name },
        finding.pr.base,
        finding.pr.headSha,
      );
      const section = extractFileDiff(diff.raw, finding.file);
      if (section !== null) return section;
    } catch {
      // No clone or missing head SHA: fall through to the stored patch.
    }
    const patch = await this.deps.prFilePatch(finding.pr.id, finding.file);
    return patch ? withFileHeaders(finding.file, patch) : null;
  }
}
