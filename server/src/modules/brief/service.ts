import {
  BlastRadius,
  Intent,
  type BlastRadiusResponse,
  type GitHubClient,
  type PrBriefRecord,
  type PrBriefState,
  type StructuredResult,
} from '@devdigest/shared';
import { ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { createPromptLogger, type PromptLogger } from '../../platform/prompt-log.js';
import { classifyFile } from '../smart-diff/index.js';
import { BRIEF_CALL, MAX_FILES } from './constants.js';
import { BriefAnswer } from './domain/answer.js';
import {
  buildBriefInput,
  type BriefDocText,
  type BriefDocsFact,
  type BriefFacts,
  type BriefIntentFact,
} from './domain/input.js';
import { cappedRanges } from './domain/ranges.js';
import { validateAnswer, type ValidatedAnswer } from './domain/validate.js';
import type { AgentDocumentPaths } from './domain/documents.js';
import type { BriefCallContext, BriefPrFile, BriefPull, BriefServiceDeps } from './ports.js';
import { selectDocuments } from './domain/documents.js';

const errMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Brief use cases: read the stored brief (never a model call) and generate a new one
 * (one structured completion, an optional schema re-ask counted separately).
 *
 * Logs carry structure only: no prompt, PR, document or answer text.
 */
export class BriefService {
  constructor(private readonly deps: BriefServiceDeps) {}

  async get(workspaceId: string, prId: string): Promise<PrBriefState> {
    const pull = await this.requirePull(workspaceId, prId);
    const record = await this.deps.store.getBrief(workspaceId, prId);
    return {
      pr_id: pull.id,
      current_head_sha: pull.headSha,
      stale: !!record && record.head_sha !== pull.headSha,
      record,
    };
  }

  async generate(workspaceId: string, prId: string, ctx: BriefCallContext): Promise<PrBriefState> {
    let pull = await this.requirePull(workspaceId, prId);

    // 2. One GitHub call yields detail and files; persisted together BEFORE blast / inputs are read.
    let files: BriefPrFile[] | null = null;
    let additions = 0;
    let deletions = 0;
    let filesCount = pull.filesCount;
    const detail = await this.fetchDetail(pull);
    if (detail) {
      const snapshotFiles: BriefPrFile[] = detail.files.slice(0, MAX_FILES).map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch ?? null,
      }));
      const snapshot = {
        title: detail.title,
        body: detail.body ?? null,
        headSha: detail.head_sha,
        additions: detail.additions,
        deletions: detail.deletions,
        filesCount: detail.files_count,
        files: snapshotFiles,
      };
      await this.deps.store.refreshPull(prId, snapshot);
      pull = { ...pull, title: snapshot.title, body: snapshot.body, headSha: snapshot.headSha, filesCount: snapshot.filesCount };
      files = snapshotFiles;
      additions = snapshot.additions;
      deletions = snapshot.deletions;
      filesCount = snapshot.filesCount;
    } else {
      files = await this.deps.store.getPrFiles(prId);
      additions = files.reduce((n, f) => n + f.additions, 0);
      deletions = files.reduce((n, f) => n + f.deletions, 0);
    }

    // 3. No known files → no model request (an empty list once produced a fake clean result).
    if (files.length === 0) {
      throw new ValidationError('This pull request has no known changed files; nothing to brief.');
    }

    // 4. Intent: read only, never derive.
    let intentFact: BriefIntentFact | null = null;
    let intentSnapshot: Intent | null = null;
    let issues: { ref: string; status: string }[] = [];
    try {
      const state = await this.deps.intent.get(workspaceId, prId);
      const rec = state.record;
      if (rec) {
        intentFact = {
          summary: rec.intent,
          inScope: rec.in_scope,
          outOfScope: rec.out_of_scope,
          confidence: rec.confidence,
          stale: state.stale,
        };
        intentSnapshot = Intent.parse({ intent: rec.intent, in_scope: rec.in_scope, out_of_scope: rec.out_of_scope });
        issues = rec.sources.filter((s) => s.kind === 'issue').map((s) => ({ ref: s.ref, status: s.status }));
      }
    } catch {
      intentFact = null;
    }

    // 5. Blast: a throw is "missing".
    let blast: BlastRadiusResponse | null = null;
    let blastUnavailable: string | null = null;
    try {
      blast = await this.deps.blast.getForPull(workspaceId, prId);
    } catch (err) {
      blastUnavailable = `blast radius could not be read (${err instanceof Error ? err.name : 'error'})`;
    }

    // 6. Attached documents (best effort; failures are named in the note).
    const docs = await this.readDocs(workspaceId, pull.repoId);

    // 7. Role and capped ranges per file.
    const facts: BriefFacts = {
      pr: {
        number: pull.number,
        title: pull.title,
        baseRef: pull.base,
        headRef: pull.branch,
        headSha: pull.headSha,
        filesCount,
        additions,
        deletions,
      },
      files: files.map((f) => ({
        path: f.path,
        role: classifyFile(f.path),
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch,
      })),
      intent: intentFact,
      blast,
      blastUnavailable,
      description: pull.body,
      issues,
      docs,
    };

    // 8. Assemble and trim.
    const input = buildBriefInput(facts);
    if (input.overBudget) {
      throw new ValidationError('The pull request is too large to brief within the input budget.');
    }

    // 9. Model + provider (a ConfigError for a missing key propagates unchanged).
    const { provider, model } = await this.deps.resolveModel(workspaceId);
    const llm = await this.deps.getLlm(provider);

    // 10. ONE structured completion.
    const plog = createPromptLogger(ctx.logger, { correlationId: ctx.correlationId, prId }, this.deps.verbose);
    const base = { headSha: pull.headSha, provider, model, estInputTokens: input.estTokens, trimSteps: input.trimSteps };
    const started = Date.now();
    let res: StructuredResult<BriefAnswer>;
    try {
      res = await llm.completeStructured<BriefAnswer>({
        model,
        schema: BriefAnswer,
        schemaName: BRIEF_CALL.schemaName,
        messages: input.messages,
        temperature: BRIEF_CALL.temperature,
        maxTokens: BRIEF_CALL.maxTokens,
        timeoutMs: BRIEF_CALL.timeoutMs,
        maxRetries: BRIEF_CALL.maxRetries,
        sessionId: `brief:${pull.repo.owner}/${pull.repo.name}#${pull.number}`,
      });
    } catch (err) {
      const attempts = (err as { attempts?: unknown } | null)?.attempts;
      this.logLlm(plog, {
        ...base,
        ok: false,
        reasks: typeof attempts === 'number' && attempts > 1 ? 1 : 0,
        tokensIn: null,
        tokensOut: null,
        costUsd: null,
        durationMs: Date.now() - started,
        droppedRisks: 0,
        droppedFocus: 0,
      });
      throw new ExternalServiceError(`Brief generation failed: ${errMessage(err)}`);
    }
    const durationMs = Date.now() - started;
    const reasks = Math.min(1, Math.max(0, res.attempts - 1));

    // 11. Validate against the SAME capped ranges the prompt showed.
    let validated: ValidatedAnswer;
    try {
      validated = validateAnswer(res.data, {
        prFiles: files.map((f) => ({ path: f.path, ranges: cappedRanges(f.patch) })),
        blast,
      });
    } catch (err) {
      this.logLlm(plog, {
        ...base,
        ok: false,
        reasks,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        costUsd: res.costUsd,
        durationMs,
        droppedRisks: 0,
        droppedFocus: 0,
      });
      throw new ExternalServiceError(`Brief generation returned invalid output: ${errMessage(err)}`);
    }

    // 12. Exactly one brief.llm line.
    this.logLlm(plog, {
      ...base,
      ok: true,
      reasks,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      costUsd: res.costUsd, // null stays null
      durationMs,
      droppedRisks: validated.droppedRisks,
      droppedFocus: validated.droppedFocus,
    });

    // 13. Record.
    const record: PrBriefRecord = {
      summary: validated.summary,
      intent: intentSnapshot,
      blast: blast ? BlastRadius.parse(blast) : null,
      risks: { risks: validated.risks },
      history: { history: [] },
      review_focus: validated.review_focus,
      head_sha: pull.headSha,
      generated_at: new Date().toISOString(),
      provider,
      model,
      inputs: input.inputs,
    };

    // 14. Replace the stored record (a failure above never reaches here: the old one is kept).
    await this.deps.store.saveBrief(prId, record);
    return { pr_id: pull.id, current_head_sha: pull.headSha, stale: false, record };
  }

  // ---------------------------------------------------------------- internals

  private async requirePull(workspaceId: string, prId: string): Promise<BriefPull> {
    const pull = await this.deps.store.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private async fetchDetail(pull: BriefPull) {
    let gh: GitHubClient;
    try {
      gh = await this.deps.getGitHub();
    } catch {
      return null;
    }
    return gh.getPullRequest(pull.repo, pull.number).catch(() => null);
  }

  private async readDocs(workspaceId: string, repoId: string): Promise<BriefDocsFact> {
    let agents: AgentDocumentPaths[] | null;
    try {
      agents = await this.deps.docs.attachedPathsByAgent(workspaceId, repoId);
    } catch {
      return { agents: [], texts: new Map(), unavailable: 'attached documents could not be listed' };
    }
    if (!agents || agents.length === 0) return { agents: [], texts: new Map(), unavailable: null };

    const texts = new Map<string, BriefDocText>();
    for (const path of selectDocuments(agents)) {
      try {
        const r = await this.deps.docs.readDocument(workspaceId, repoId, path);
        texts.set(path, r.ok ? { content: r.text } : { skipped: r.reason.replace('_', ' ') });
      } catch {
        texts.set(path, { skipped: 'unreadable' });
      }
    }
    const noClone = [...texts.values()].every((t) => 'skipped' in t && t.skipped === 'no clone');
    return { agents, texts, unavailable: noClone ? 'repository clone is missing' : null };
  }

  private logLlm(plog: PromptLogger, fields: Record<string, unknown>): void {
    plog.info({ event: 'brief.llm', calls: 1, ...fields }, `brief.llm calls=1 reasks=${String(fields.reasks)}`);
  }
}
