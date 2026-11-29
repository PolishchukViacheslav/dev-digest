import type {
  GitHubClient,
  IntentSource,
  PrIntent,
  PrIntentState,
  StructuredResult,
  WebFetchFailure,
} from '@devdigest/shared';
import { ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { createPromptLogger, type PromptLogger } from '../../platform/prompt-log.js';
import type { IntentPull, IntentServiceDeps } from './ports.js';
import type { IntentCallContext, IntentFacade, ReviewIntentResult } from './types.js';
import {
  CLASSIFIER,
  MAX_BODY_FOR_REFS_CHARS,
  MAX_HTML_INPUT_CHARS,
  MAX_OUTLINE_FILES,
  MAX_SOURCE_CHARS,
  MAX_TOTAL_SOURCE_CHARS,
  PR_BODY_MAX_CHARS,
} from './constants.js';
import { parseReferences, type ParsedReference } from './domain/references.js';
import {
  outlineFromPatches,
  outlineFromRawDiff,
  renderOutline,
  type OutlineFile,
} from './domain/diff-outline.js';
import { htmlToText, truncate } from './domain/text.js';
import {
  IntentClassification,
  deriveMissingContext,
  finalizeConfidence,
  mergeMissing,
  normalizeClassification,
} from './domain/classification.js';
import { buildClassifierMessages } from './domain/classifier-prompt.js';

/** A reference after the (best-effort) fetch, before the char budgets apply. */
type ResolvedRef = {
  kind: 'issue' | 'spec';
  ref: string;
  status: IntentSource['status'];
  detail: string | null;
  text?: string;
};

const FETCH_DETAIL: Record<WebFetchFailure, string> = {
  invalid_url: 'invalid URL',
  blocked_scheme: 'only https URLs are fetched',
  blocked_port: 'only port 443 is allowed',
  blocked_address: 'blocked: private or local network address',
  dns_failed: 'host could not be resolved',
  timeout: 'timed out',
  too_many_redirects: 'too many redirects',
  http_status: 'HTTP error',
  unsupported_content_type: 'not a text document',
  network_error: 'request failed',
};

const short = (sha: string | null | undefined) => (sha ?? '').slice(0, 7);
const errMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Intent layer use cases: derive a PR's intent with a cheap classifier model
 * (title, body, linked issues, referenced plans/specs, changed files with hunk
 * headers only — never diff bodies), store it with the head SHA, reuse it while
 * the SHA is unchanged.
 *
 * Logs carry structure only (sections, sources, lengths, token estimates,
 * model, correlationId) — never secrets, diff bodies or fetched contents.
 */
export class IntentService implements IntentFacade {
  constructor(private readonly deps: IntentServiceDeps) {}

  async get(workspaceId: string, prId: string): Promise<PrIntentState> {
    const pull = await this.requirePull(workspaceId, prId);
    const record = await this.deps.store.getIntent(prId);
    return {
      pr_id: pull.id,
      current_head_sha: pull.headSha,
      stale: !!record && record.head_sha !== pull.headSha,
      record: record ?? null,
    };
  }

  async derive(workspaceId: string, prId: string, ctx: IntentCallContext): Promise<PrIntentState> {
    let pull = await this.requirePull(workspaceId, prId);
    const plog = this.promptLogger(ctx, prId);
    const gh = await this.deps.getGitHub().catch(() => null);

    let files: OutlineFile[] | null = null;
    let rawDiffChars: number | undefined;
    const detail = gh ? await gh.getPullRequest(pull.repo, pull.number).catch(() => null) : null;
    if (detail) {
      rawDiffChars = detail.files.reduce((n, f) => n + (f.patch?.length ?? 0), 0);
      const snapshot = { title: detail.title, body: detail.body ?? null, headSha: detail.head_sha };
      await this.deps.store.refreshPullSnapshot(prId, snapshot);
      pull = { ...pull, ...snapshot };
      files = outlineFromPatches(detail.files);
      plog.info({ event: 'intent.snapshot', source: 'github', headSha: pull.headSha }, 'pr snapshot refreshed from GitHub');
    } else {
      plog.info({ event: 'intent.snapshot', source: 'stored', headSha: pull.headSha }, 'GitHub unavailable — using stored PR snapshot');
      files = await this.storedOutline(pull);
    }

    const intent = await this.classifyAndSave(pull, files, gh, ctx, plog, rawDiffChars);
    return { pr_id: pull.id, current_head_sha: pull.headSha, stale: false, record: intent };
  }

  async resolveForReview(
    input: { workspaceId: string; prId: string; headSha: string; diff: { raw: string } },
    ctx: IntentCallContext,
  ): Promise<ReviewIntentResult> {
    const plog = this.promptLogger(ctx, input.prId);
    const stored = await this.deps.store.getIntent(input.prId);
    if (stored && stored.head_sha === input.headSha) {
      ctx.log?.info(`Intent reused from cache (sha ${short(input.headSha)}) — no classifier call`);
      plog.info({ event: 'intent.reused', headSha: input.headSha, reused: true }, 'intent reused from cache');
      return { intent: stored, reused: true };
    }
    const pull = await this.requirePull(input.workspaceId, input.prId);
    const files = outlineFromRawDiff(input.diff.raw);
    const gh = await this.deps.getGitHub().catch(() => null);
    const intent = await this.classifyAndSave(
      { ...pull, headSha: input.headSha },
      files,
      gh,
      ctx,
      plog,
      input.diff.raw.length,
    );
    return { intent, reused: false };
  }

  // ---------------------------------------------------------------- internals

  private async requirePull(workspaceId: string, prId: string): Promise<IntentPull> {
    const pull = await this.deps.store.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private promptLogger(ctx: IntentCallContext, prId: string): PromptLogger {
    return createPromptLogger(
      ctx.logger,
      { correlationId: ctx.correlationId, prId, call: 'intent_classifier' },
      this.deps.verbose,
    );
  }

  /** Outline without GitHub: stored pr_files patches, else a local git diff, else empty. */
  private async storedOutline(pull: IntentPull): Promise<OutlineFile[]> {
    const files = await this.deps.store.getPrFiles(pull.id);
    if (files.length > 0) return outlineFromPatches(files);
    try {
      return outlineFromRawDiff((await this.deps.git.diff(pull.repo, pull.base, pull.headSha)).raw);
    } catch {
      return [];
    }
  }

  private async resolveRef(
    ref: ParsedReference,
    pull: IntentPull,
    gh: GitHubClient | null,
  ): Promise<ResolvedRef> {
    switch (ref.kind) {
      case 'skipped':
        return { kind: ref.target, ref: ref.ref, status: 'skipped', detail: ref.reason };
      case 'issue': {
        // Only the PR's own repository: the token may read private issues elsewhere, and a
        // PR body must not make the server copy them into a third-party model call.
        if (ref.repo.owner.toLowerCase() !== pull.repo.owner.toLowerCase() || ref.repo.name.toLowerCase() !== pull.repo.name.toLowerCase()) {
          return { kind: 'issue', ref: ref.ref, status: 'skipped', detail: 'issue in another repository — not fetched' };
        }
        if (!gh) return { kind: 'issue', ref: ref.ref, status: 'unreachable', detail: 'GitHub token not configured' };
        try {
          const issue = await gh.getIssue(ref.repo, ref.number);
          return {
            kind: 'issue',
            ref: ref.ref,
            status: 'used',
            detail: null,
            text: `#${issue.number} ${issue.title}\n\n${issue.body ?? ''}`.trim(),
          };
        } catch (err) {
          const notFound = /404|not found/i.test(errMessage(err));
          return { kind: 'issue', ref: ref.ref, status: 'unreachable', detail: notFound ? 'not found' : 'request failed' };
        }
      }
      case 'spec_path':
        return this.readSpecPath(ref.path, pull);
      case 'spec_url': {
        const res = await this.deps.web.fetchText(ref.url);
        if (!res.ok) {
          const detail = res.reason === 'http_status' ? res.detail : FETCH_DETAIL[res.reason];
          return { kind: 'spec', ref: ref.ref, status: 'unreachable', detail };
        }
        const html = res.contentType === 'text/html' || res.contentType === 'application/xhtml+xml';
        return { kind: 'spec', ref: ref.ref, status: 'used', detail: null, text: html ? htmlToText(res.text.slice(0, MAX_HTML_INPUT_CHARS)) : res.text };
      }
    }
  }

  /** PR head commit → (fetch head, retry) → default-branch checkout → unreachable. */
  private async readSpecPath(path: string, pull: IntentPull): Promise<ResolvedRef> {
    const { git } = this.deps;
    const used = (text: string, detail: string | null = null): ResolvedRef => ({
      kind: 'spec',
      ref: path,
      status: 'used',
      detail,
      text,
    });
    try {
      return used(await git.readFileAt(pull.repo, pull.headSha, path));
    } catch {
      // The head commit may not be in the clone yet.
    }
    try {
      await git.fetchPullHead(pull.repo, pull.number);
      return used(await git.readFileAt(pull.repo, pull.headSha, path));
    } catch {
      // Fall through to the default-branch checkout.
    }
    try {
      const text = await git.readFile(pull.repo, path);
      if (text.trim().length > 0) return used(text, 'read from default-branch checkout');
    } catch {
      // Not in the checkout either.
    }
    return { kind: 'spec', ref: path, status: 'unreachable', detail: 'not found in repository' };
  }

  /** Apply the per-source and total char budgets (in reference order). */
  private applyBudgets(resolved: ResolvedRef[]): { sources: IntentSource[]; texts: Map<number, string> } {
    const sources: IntentSource[] = [];
    const texts = new Map<number, string>();
    let total = 0;
    for (const r of resolved) {
      if (r.text === undefined) {
        sources.push({ kind: r.kind, ref: r.ref, status: r.status, detail: r.detail, chars: 0 });
        continue;
      }
      if (r.text.trim().length === 0) {
        sources.push({ kind: r.kind, ref: r.ref, status: 'empty', detail: 'no content', chars: 0 });
        continue;
      }
      const room = Math.min(MAX_SOURCE_CHARS, MAX_TOTAL_SOURCE_CHARS - total);
      if (room <= 0) {
        sources.push({ kind: r.kind, ref: r.ref, status: 'skipped', detail: 'context budget reached', chars: 0 });
        continue;
      }
      const t = truncate(r.text, room);
      total += t.text.length;
      texts.set(sources.length, t.text);
      sources.push({
        kind: r.kind,
        ref: r.ref,
        status: t.truncated ? 'truncated' : 'used',
        detail: t.truncated ? `truncated to ${t.text.length} chars` : r.detail,
        chars: t.text.length,
      });
    }
    return { sources, texts };
  }

  private async classifyAndSave(
    pull: IntentPull,
    files: OutlineFile[],
    gh: GitHubClient | null,
    ctx: IntentCallContext,
    plog: PromptLogger,
    rawDiffChars?: number,
  ): Promise<PrIntent> {
    // 1–2. References → best-effort fetch (never throws) → budgets.
    const refs = parseReferences(pull.body?.slice(0, MAX_BODY_FOR_REFS_CHARS) ?? null, pull.repo, pull.number);
    const settled = await Promise.allSettled(refs.map((r) => this.resolveRef(r, pull, gh)));
    const resolved = settled.map((s, i): ResolvedRef =>
      s.status === 'fulfilled'
        ? s.value
        : {
            kind: refs[i]!.kind === 'issue' ? 'issue' : 'spec',
            ref: refs[i]!.ref,
            status: 'unreachable',
            detail: 'request failed',
          },
    );
    const { sources: refSources, texts } = this.applyBudgets(resolved);

    // 3. Title/body first, outline last.
    const rawBody = pull.body?.trim() ? pull.body : null;
    const body = rawBody ? truncate(rawBody, PR_BODY_MAX_CHARS) : null;
    const outline = renderOutline(files);
    const outlineTruncated =
      outline.files > MAX_OUTLINE_FILES || files.some((f) => f.omittedHunks > 0);
    const sources: IntentSource[] = [
      { kind: 'pr_title', ref: 'title', status: pull.title.trim() ? 'used' : 'empty', detail: null, chars: pull.title.length },
      body
        ? {
            kind: 'pr_body',
            ref: 'description',
            status: body.truncated ? 'truncated' : 'used',
            detail: body.truncated ? `truncated to ${PR_BODY_MAX_CHARS} chars` : null,
            chars: body.text.length,
          }
        : { kind: 'pr_body', ref: 'description', status: 'empty', detail: 'the author wrote no description', chars: 0 },
      ...refSources,
      {
        kind: 'file_outline',
        ref: `${outline.files} files · ${outline.hunks} hunks`,
        status: outline.files === 0 ? 'empty' : outlineTruncated ? 'truncated' : 'used',
        detail: outlineTruncated ? `capped at ${MAX_OUTLINE_FILES} files / hunk headers per file` : null,
        chars: outline.text.length,
      },
    ];

    // 4. Model + provider (a ConfigError for a missing key propagates).
    const { provider, model } = await this.deps.resolveModel(pull.workspaceId);
    const llm = await this.deps.getLlm(provider);

    // 5. Prompt + structure-only log line.
    const pick = (kind: 'issue' | 'spec') =>
      refSources.flatMap((s, i) => {
        const text = texts.get(i);
        return s.kind === kind && text !== undefined ? [{ ref: s.ref, text }] : [];
      });
    const unavailable = refSources
      .filter((s) => s.status === 'unreachable' || s.status === 'skipped')
      .map((s) => ({ ref: s.ref, detail: s.detail ?? s.status }));
    const { messages, sections } = buildClassifierMessages({
      title: pull.title,
      body: body?.text ?? null,
      issues: pick('issue'),
      specs: pick('spec'),
      unavailable,
      outline: outline.text,
    });
    const totalChars = messages.reduce((n, m) => n + m.content.length, 0);
    const inputTokens = sections.reduce((n, s) => n + s.estTokens, 0);
    plog.info(
      {
        event: 'llm.prompt',
        provider,
        model,
        headSha: pull.headSha,
        sections,
        totalChars,
        estTokens: inputTokens,
        ...(rawDiffChars !== undefined
          ? { diffBodyCharsExcluded: Math.max(0, rawDiffChars - outline.text.length) }
          : {}),
        sources: sources.map(({ kind, ref, status, detail, chars }) => ({ kind, ref, status, detail, chars })),
      },
      'intent classifier prompt assembled',
    );
    plog.verbose?.(
      {
        event: 'llm.prompt.verbose',
        trustedText: { system: messages[0]?.content ?? '' },
        fileOutline: outline.text,
        prTitle: pull.title,
      },
      'intent classifier prompt (trusted parts + outline)',
    );

    // 6. Classifier call.
    // Live Log: how much the classifier reads vs. what sending the whole diff would cost.
    ctx.log?.info(
      `Intent input: ~${inputTokens} est. tokens` +
        (rawDiffChars !== undefined ? ` (vs ~${Math.ceil(rawDiffChars / 4)} for the full diff — bodies are never sent)` : ''),
    );
    ctx.log?.tool(`Calculating intent… (${provider}/${model})`);
    const started = Date.now();
    let res: StructuredResult<IntentClassification>;
    try {
      res = await llm.completeStructured<IntentClassification>({
        model,
        schema: IntentClassification,
        schemaName: CLASSIFIER.schemaName,
        messages,
        temperature: CLASSIFIER.temperature,
        maxTokens: CLASSIFIER.maxTokens,
        timeoutMs: CLASSIFIER.timeoutMs,
        maxRetries: CLASSIFIER.maxRetries,
        sessionId: `intent:${pull.repo.owner}/${pull.repo.name}#${pull.number}`,
      });
    } catch (err) {
      throw new ExternalServiceError(`Intent classifier failed: ${errMessage(err)}`);
    }
    const durationMs = Date.now() - started;
    plog.info(
      {
        event: 'llm.call',
        provider,
        model: res.model || model,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        // null = unknown price (never coerced to 0).
        costUsd: res.costUsd,
        attempts: res.attempts,
        durationMs,
      },
      'intent classifier llm call done',
    );
    ctx.log?.tool(
      `Intent classifier done — ${res.tokensIn} in / ${res.tokensOut} out tokens · ${model} · ${(durationMs / 1000).toFixed(1)}s`,
      { tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd },
    );

    // 7. Normalize + deterministic confidence / missing context.
    let normalized: IntentClassification;
    try {
      normalized = normalizeClassification(res.data);
    } catch (err) {
      throw new ExternalServiceError(`Intent classifier returned invalid output: ${errMessage(err)}`);
    }
    const isProse = (s: IntentSource) => s.kind === 'issue' || s.kind === 'spec';
    const confidence = finalizeConfidence(normalized.confidence, {
      hasBody: body !== null,
      usedProseSources: sources.filter((s) => isProse(s) && (s.status === 'used' || s.status === 'truncated')).length,
      unreachableOrSkipped: sources.filter((s) => isProse(s) && (s.status === 'unreachable' || s.status === 'skipped')).length,
    });

    // 8. Persist.
    const intent: PrIntent = {
      intent: normalized.intent,
      in_scope: normalized.in_scope,
      out_of_scope: normalized.out_of_scope,
      confidence,
      missing_context: mergeMissing(deriveMissingContext(sources), normalized.missing_context),
      sources,
      head_sha: pull.headSha,
      provider,
      model,
      derived_at: new Date().toISOString(),
    };
    await this.deps.store.saveIntent(pull.id, intent);

    // 9. Outcome logs.
    const usedCount = sources.filter((s) => s.status === 'used' || s.status === 'truncated').length;
    const unavailableCount = sources.filter((s) => s.status === 'unreachable' || s.status === 'skipped').length;
    plog.info(
      {
        event: 'intent.derived',
        headSha: pull.headSha,
        confidence,
        inScope: intent.in_scope.length,
        outOfScope: intent.out_of_scope.length,
        missingContext: intent.missing_context.length,
        reused: false,
      },
      'intent derived',
    );
    ctx.log?.result(
      `Intent derived — confidence ${confidence} · ${intent.in_scope.length} in scope · ${intent.out_of_scope.length} out of scope · sources ${usedCount} used / ${unavailableCount} unavailable`,
    );
    plog.verbose?.(
      {
        event: 'intent.result.verbose',
        intent: { summary: intent.intent, in_scope: intent.in_scope, out_of_scope: intent.out_of_scope },
      },
      'intent classifier result',
    );
    return intent;
  }
}
