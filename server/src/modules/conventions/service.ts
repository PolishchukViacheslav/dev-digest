import type {
  ConventionCandidate,
  ConventionList,
  ConventionPatch,
  ConventionScanStats,
  ConventionSkillDraft,
  ConventionSkillInput,
  Skill,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { ConventionRepo, ConventionsServiceDeps, NewConvention } from './ports.js';
import {
  ExtractionOutput,
  buildConventionsSkill,
  buildExtractionMessages,
  conventionsSkillName,
  clampConfidence,
  configCandidatePaths,
  locateSnippet,
  normalizePath,
  ruleKey,
  truncateContent,
  type SourceFile,
} from './domain.js';
import {
  EXTRACTION_MAX_TOKENS,
  EXTRACTION_SCHEMA_NAME,
  EXTRACTION_TIMEOUT_MS,
  MAX_CANDIDATES,
  MAX_CONFIG_CHARS,
  MAX_CONFIG_FILES,
  MAX_SAMPLE_CHARS,
  SAMPLE_FILE_COUNT,
} from './constants.js';

/**
 * Conventions Extractor use cases.
 *
 * extract = code picks the files (configs + top-ranked sources from repo-intel)
 *         → ONE structured call to the `conventions` feature model
 *         → code verifies every candidate's evidence against the real file
 *         → only verified, not-yet-decided candidates are stored as pending.
 */
export class ConventionsService {
  constructor(private readonly deps: ConventionsServiceDeps) {}

  async list(workspaceId: string, repoId: string): Promise<ConventionList> {
    await this.requireRepo(workspaceId, repoId);
    return this.snapshot(workspaceId, repoId);
  }

  async extract(workspaceId: string, repoId: string): Promise<ConventionList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!repo.clonePath) {
      throw new AppError('repo_not_cloned', 'The repository is not cloned yet. Wait for the clone to finish and retry.', 409);
    }
    const cloneRoot = repo.clonePath;

    // 1. Code picks the input — the model never chooses what it reads.
    const samplePaths = await this.deps.sampler.getConventionSamples(repoId, SAMPLE_FILE_COUNT);
    if (samplePaths.length === 0) {
      throw new AppError(
        'repo_not_indexed',
        'No ranked source files for this repository yet. Let indexing finish (open its pull requests once) and retry.',
        409,
      );
    }
    const files = await this.readSources(cloneRoot, samplePaths);
    if (!files.some((f) => f.kind === 'sample')) {
      throw new AppError('samples_unreadable', 'None of the sampled files could be read from the clone.', 409);
    }

    // 2. One structured call.
    const { provider, model } = await this.deps.resolveModel(workspaceId);
    const llm = await this.deps.getLLM(provider);
    const { data } = await llm.completeStructured({
      model,
      schema: ExtractionOutput,
      schemaName: EXTRACTION_SCHEMA_NAME,
      messages: buildExtractionMessages(repo.fullName, files),
      maxTokens: EXTRACTION_MAX_TOKENS,
      timeoutMs: EXTRACTION_TIMEOUT_MS,
    });

    // 3. Code checks the evidence and drops what was already decided.
    const existing = await this.deps.store.listByRepo(workspaceId, repoId);
    const decided = new Set(existing.filter((c) => c.status !== 'pending').map((c) => ruleKey(c.rule)));
    const contents = new Map(files.map((f) => [f.path, f.content]));
    const { fresh, droppedNoEvidence, skippedDuplicates } = await this.verify(
      data.conventions,
      cloneRoot,
      contents,
      decided,
    );

    await this.deps.store.replacePending(workspaceId, repoId, fresh);

    const scan: ConventionScanStats = {
      sample_files: files.map((f) => f.path),
      proposed: data.conventions.length,
      dropped_no_evidence: droppedNoEvidence,
      skipped_duplicates: skippedDuplicates,
    };
    return { ...(await this.snapshot(workspaceId, repoId)), scan };
  }

  async update(workspaceId: string, id: string, patch: ConventionPatch): Promise<ConventionCandidate> {
    const updated = await this.deps.store.update(workspaceId, id, {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
    });
    if (!updated) throw new NotFoundError('Convention not found');
    return updated;
  }

  /**
   * Pre-filled skill from the accepted candidates (or the accepted subset in
   * `ids`, to split them into several skills), for the user to edit before saving.
   */
  async skillDraft(workspaceId: string, repoId: string, ids?: string[]): Promise<ConventionSkillDraft> {
    const { repo, selected, acceptedTotal } = await this.selectAccepted(workspaceId, repoId, ids);
    const draft = buildConventionsSkill(repo.fullName, selected, conventionsSkillName(selected, acceptedTotal));
    return { name: draft.name, description: draft.description, body: draft.body, convention_ids: draft.conventionIds };
  }

  /** Save the edited draft as a `convention` / `extracted` skill. */
  async createSkill(workspaceId: string, repoId: string, input: ConventionSkillInput): Promise<Skill> {
    const { selected } = await this.selectAccepted(workspaceId, repoId, input.convention_ids);
    const evidenceFiles = [...new Set(selected.map((c) => c.evidence_path))];
    return this.deps.skills.insert({
      workspaceId,
      name: input.name,
      description: input.description,
      type: 'convention',
      source: 'extracted',
      body: input.body,
      enabled: input.enabled,
      evidenceFiles,
    });
  }

  // ---- internals -----------------------------------------------------------

  private async requireRepo(workspaceId: string, repoId: string): Promise<ConventionRepo> {
    const repo = await this.deps.store.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  private async snapshot(workspaceId: string, repoId: string): Promise<ConventionList> {
    const candidates = await this.deps.store.listByRepo(workspaceId, repoId);
    const last = candidates.reduce<string | null>(
      (max, c) => (max === null || c.created_at > max ? c.created_at : max),
      null,
    );
    return { candidates, last_scan_at: last };
  }

  /** Accepted candidates, narrowed to `ids` when given; ids that aren't accepted are ignored. */
  private async selectAccepted(workspaceId: string, repoId: string, ids?: string[]) {
    const repo = await this.requireRepo(workspaceId, repoId);
    const accepted = (await this.deps.store.listByRepo(workspaceId, repoId)).filter(
      (c) => c.status === 'accepted',
    );
    if (accepted.length === 0) {
      throw new AppError('no_accepted_conventions', 'Accept at least one convention first.', 400);
    }
    const wanted = ids?.length ? new Set(ids) : null;
    const selected = wanted ? accepted.filter((c) => wanted.has(c.id)) : accepted;
    if (selected.length === 0) {
      throw new AppError('no_accepted_conventions', 'Select at least one accepted convention.', 400);
    }
    return { repo, selected, acceptedTotal: accepted.length };
  }

  /** Configs (capped) first, then the ranked samples; unreadable files are skipped. */
  private async readSources(cloneRoot: string, samplePaths: string[]): Promise<SourceFile[]> {
    const configs: SourceFile[] = [];
    for (const path of configCandidatePaths(samplePaths)) {
      if (configs.length >= MAX_CONFIG_FILES) break;
      const raw = await this.deps.checkout.read(cloneRoot, path);
      if (raw === null || !raw.trim()) continue;
      configs.push({ path, kind: 'config', ...truncateContent(raw, MAX_CONFIG_CHARS) });
    }
    const samples: SourceFile[] = [];
    for (const path of samplePaths) {
      const raw = await this.deps.checkout.read(cloneRoot, path);
      if (raw === null || !raw.trim()) continue;
      samples.push({ path, kind: 'sample', ...truncateContent(raw, MAX_SAMPLE_CHARS) });
    }
    return [...configs, ...samples];
  }

  /**
   * Keep a candidate only if its file exists (shown to the model, or readable
   * from the clone) and its snippet is really in that file. Evidence is
   * checked against the FULL file, so a snippet from past a truncation point
   * still counts.
   */
  private async verify(
    proposed: ExtractionOutput['conventions'],
    cloneRoot: string,
    shown: Map<string, string>,
    decided: Set<string>,
  ) {
    const fresh: NewConvention[] = [];
    const seen = new Set<string>();
    let droppedNoEvidence = 0;
    let skippedDuplicates = 0;
    const fullCache = new Map<string, string | null>();

    for (const c of proposed) {
      const rule = c.rule.trim();
      const key = ruleKey(rule);
      if (!key) {
        droppedNoEvidence++;
        continue;
      }
      if (decided.has(key) || seen.has(key)) {
        skippedDuplicates++;
        continue;
      }

      const path = normalizePath(c.evidence_path);
      if (!fullCache.has(path)) fullCache.set(path, await this.deps.checkout.read(cloneRoot, path));
      const content = fullCache.get(path) ?? shown.get(path) ?? null;
      const located = content === null ? null : locateSnippet(content, c.evidence_snippet);
      if (!located) {
        droppedNoEvidence++;
        continue;
      }

      seen.add(key);
      fresh.push({
        rule,
        category: c.category.trim().toLowerCase() || null,
        evidencePath: path,
        evidenceSnippet: located.snippet,
        evidenceStartLine: located.startLine,
        evidenceEndLine: located.endLine,
        confidence: clampConfidence(c.confidence),
      });
      if (fresh.length >= MAX_CANDIDATES) break;
    }
    return { fresh, droppedNoEvidence, skippedDuplicates };
  }
}
