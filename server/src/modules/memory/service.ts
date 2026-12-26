import type {
  CuratorApplyRequest,
  CuratorProposal,
  CuratorResult,
  LearnResponse,
  MemoryEntry,
  MemoryEvent,
  MemoryList,
  MemoryListQuery,
  MemoryPulled,
  MemoryScope,
  MemoryUpdate,
  UnifiedDiff,
} from '@devdigest/shared';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  CONTENT_MAX,
  CURATOR_REASON,
  DELETE_REASON,
  RESTORE_REASON,
  SEARCH_RANK_LIMIT,
} from './constants.js';
import { buildCuratorReport, mergeEntries } from './domain/curator.js';
import {
  assertWideScopeConfirmed,
  isStale,
  isWideScope,
  scopeCoversRepo,
} from './domain/policy.js';
import { diffSignals, selectRelevant } from './domain/relevance.js';
import { keywordScore, queryTerms, rankByCosine } from './domain/search.js';
import type { CuratorStep, MemoryPatch, MemoryServiceDeps } from './ports.js';
import type { LearnedDismissal, LearnInput, MemoryFacade } from './types.js';

const SCOPES: MemoryScope[] = ['repo', 'global', 'team'];
const KINDS = ['decision', 'convention', 'preference', 'fact', 'learning'] as const;

/**
 * The memory use cases. The facade methods (`learn`, `selectForRun`, `learnedDismissals`) are what
 * the reviews module calls; the rest serve the Memory screen. Depends on ports only (R3).
 */
export class MemoryService implements MemoryFacade {
  constructor(private readonly deps: MemoryServiceDeps) {}

  // ------------------------------------------------------------------ facade

  async learn(input: LearnInput): Promise<LearnResponse> {
    const { workspaceId, userId, repoId, findingId, request, source } = input;
    assertWideScopeConfirmed(request.scope, request.confirm_wide_scope);
    const existing = await this.deps.store.findActiveByFinding(workspaceId, findingId);
    if (existing) return { memory_id: existing.id, created: false };

    const content = this.cleanContent(request.content);
    const entry = await this.deps.store.insert({
      workspaceId,
      repoId: isWideScope(request.scope) ? null : repoId,
      scope: request.scope,
      kind: request.kind,
      content,
      confidence: request.confidence,
      sources: [{ ...source, finding_id: source.finding_id ?? findingId, repo_id: source.repo_id ?? repoId }],
      findingId,
      history: [this.event('created', userId, null)],
    });
    return { memory_id: entry.id, created: true };
  }

  async selectForRun(input: { workspaceId: string; repoId: string; diff: UnifiedDiff }): Promise<MemoryPulled[]> {
    const { workspaceId, repoId, diff } = input;
    const candidates = await this.deps.store.listActiveCovering(workspaceId, repoId);
    const picked = selectRelevant(candidates, repoId, diffSignals(diff), this.deps.estimateTokens);
    if (picked.length > 0) {
      await this.deps.store.markUsed(
        workspaceId,
        picked.map((e) => e.id),
        this.deps.clock.now(),
      );
    }
    return picked.map((e) => ({
      id: e.id,
      scope: e.scope,
      kind: e.kind,
      pr: e.sources.find((s) => s.pr != null)?.pr ?? null,
      text: e.content,
    }));
  }

  async learnedDismissals(input: { workspaceId: string; repoId: string }): Promise<LearnedDismissal[]> {
    const entries = await this.deps.store.listActiveCovering(input.workspaceId, input.repoId);
    const out: LearnedDismissal[] = [];
    for (const e of entries) {
      if (!scopeCoversRepo(e, input.repoId)) continue;
      for (const s of e.sources) {
        if (s.decision !== 'dismissed' || !s.file || s.start_line == null || !s.title) continue;
        out.push({
          memory_id: e.id,
          file: s.file,
          start_line: s.start_line,
          end_line: s.end_line != null && s.end_line >= s.start_line ? s.end_line : s.start_line,
          title: s.title,
          category: s.category ?? null,
          severity: s.severity ?? null,
        });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ screen

  async list(workspaceId: string, query: MemoryListQuery): Promise<MemoryList> {
    const now = this.deps.clock.now();
    const all = await this.deps.store.list(workspaceId, { includeArchived: query.include_archived });
    const terms = query.q ? queryTerms(query.q) : [];
    const scored = all
      .filter((e) => e.state === 'archived' || query.include_stale || !isStale(e, now))
      .map((entry) => ({ entry, score: keywordScore(entry, terms) }))
      .filter((r) => r.score > 0);

    // Counts are taken before the scope and kind filters so each checkbox shows what ticking it would add.
    const counts = {
      scope: Object.fromEntries(SCOPES.map((s) => [s, 0])) as Record<MemoryScope, number>,
      kind: Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<(typeof KINDS)[number], number>,
    };
    for (const { entry } of scored) {
      counts.scope[entry.scope] += 1;
      counts.kind[entry.kind] += 1;
    }

    let rows = scored.filter(
      ({ entry }) =>
        (query.scope.length === 0 || query.scope.includes(entry.scope)) &&
        (query.kind.length === 0 || query.kind.includes(entry.kind)),
    );
    const byUpdated = (a: MemoryEntry, b: MemoryEntry) =>
      Date.parse(b.updated_at) - Date.parse(a.updated_at) || a.id.localeCompare(b.id);
    rows = terms.length > 0
      ? rows.sort((a, b) => b.score - a.score || byUpdated(a.entry, b.entry))
      : rows.sort((a, b) => byUpdated(a.entry, b.entry));

    let entries = rows.map((r) => r.entry);
    let searchMode: MemoryList['search_mode'] = 'keyword';
    if (query.q && entries.length > 0) {
      const ranked = await this.rankSemantically(query.q, entries);
      if (ranked) {
        entries = ranked;
        searchMode = 'semantic';
      }
    }

    return {
      entries,
      counts,
      search_mode: searchMode,
      last_curated_at: await this.deps.store.lastCuratedAt(workspaceId),
    };
  }

  async update(workspaceId: string, userId: string, id: string, body: MemoryUpdate): Promise<MemoryEntry> {
    const current = await this.require(workspaceId, id);
    const patch: MemoryPatch = {};
    if (body.content !== undefined) patch.content = this.cleanContent(body.content);
    if (body.kind !== undefined) patch.kind = body.kind;
    if (body.confidence !== undefined) patch.confidence = body.confidence;
    if (body.scope !== undefined) patch.scope = body.scope;
    if (Object.keys(patch).length === 0) throw new ValidationError('Provide at least one field to change');

    const nextScope = patch.scope ?? current.scope;
    // Choosing a wide scope, or editing the content of an entry that already has one, needs the confirmation.
    if (isWideScope(nextScope) && (patch.scope !== undefined || patch.content !== undefined)) {
      assertWideScopeConfirmed(nextScope, body.confirm_wide_scope);
    }
    if (patch.scope !== undefined) {
      if (isWideScope(patch.scope)) patch.repoId = null;
      else patch.repoId = current.repo_id ?? current.sources.find((s) => s.repo_id)?.repo_id ?? null;
      if (!isWideScope(patch.scope) && patch.repoId === null) {
        throw new ValidationError('This entry has no repository to bind a "repo" scope to');
      }
    }
    const updated = await this.deps.store.update(workspaceId, id, patch, this.event('edited', userId, null));
    if (!updated) throw new NotFoundError('Memory entry not found');
    return updated;
  }

  /** Delete = archive: the entry stays restorable but never reaches a prompt. */
  async archive(workspaceId: string, userId: string, id: string): Promise<MemoryEntry> {
    const current = await this.require(workspaceId, id);
    if (current.state === 'archived') return current;
    await this.deps.store.archive(workspaceId, [id], this.event('archived', userId, DELETE_REASON));
    return this.require(workspaceId, id);
  }

  async restore(workspaceId: string, userId: string, id: string): Promise<MemoryEntry> {
    const current = await this.require(workspaceId, id);
    if (current.state === 'active') return current;
    const restored = await this.deps.store.restore(workspaceId, id, this.event('restored', userId, RESTORE_REASON));
    if (!restored) throw new NotFoundError('Memory entry not found');
    return restored;
  }

  /** MAR-AC33: the report over the active entries; nothing is written. */
  async curatorDryRun(workspaceId: string): Promise<CuratorResult> {
    const now = this.deps.clock.now();
    const active = await this.deps.store.list(workspaceId, { includeArchived: false });
    const report = buildCuratorReport(active, now);
    return {
      scanned: report.scanned,
      proposals: report.proposals,
      merges: report.merges,
      removed: 0,
      dry_run: true,
      generated_at: now.toISOString(),
    };
  }

  /**
   * MAR-AC34: recompute the report, refuse (409) when any involved entry changed after the dry run,
   * then archive exactly the affected entries (a merge also inserts the merged entry) in one transaction.
   */
  async curatorApply(workspaceId: string, userId: string, body: CuratorApplyRequest): Promise<CuratorResult> {
    const now = this.deps.clock.now();
    const reportAt = Date.parse(body.based_on_report_at);
    if (Number.isNaN(reportAt)) throw new ValidationError('based_on_report_at is not a valid timestamp');

    const active = await this.deps.store.list(workspaceId, { includeArchived: false });
    const byId = new Map(active.map((e) => [e.id, e]));
    const report = buildCuratorReport(active, now);
    const wanted = new Set(body.proposal_ids);
    const selected = report.proposals.filter((p) => wanted.has(p.id));

    // A proposal that is no longer in the recomputed report was made stale by a change: ask for a new dry run.
    if (selected.length !== wanted.size) throw this.changed();
    for (const p of selected) {
      for (const id of p.entry_ids) {
        const entry = byId.get(id);
        if (!entry || Date.parse(entry.updated_at) > reportAt) throw this.changed();
      }
    }

    const archiveIds = new Set(body.archive_ids ?? []);
    const steps: CuratorStep[] = [];
    const applied: CuratorProposal[] = [];
    const merges: CuratorResult['merges'] = [];
    const consumed = new Set<string>();
    let removed = 0;

    for (const p of selected) {
      // An entry is touched by at most one applied proposal.
      if (p.entry_ids.some((id) => consumed.has(id))) continue;
      const entries = p.entry_ids.map((id) => byId.get(id)).filter((e): e is MemoryEntry => !!e);

      if (p.action === 'merge') {
        const merged = mergeEntries(entries);
        const mergedId = this.deps.newId();
        steps.push({
          insert: {
            id: mergedId,
            workspaceId,
            repoId: merged.repo_id,
            scope: merged.scope,
            kind: merged.kind,
            content: merged.content,
            confidence: merged.confidence,
            sources: merged.sources,
            findingId: null,
            history: [
              { ...this.event('created', userId, CURATOR_REASON.merged), related_ids: [...p.entry_ids] },
            ],
          },
          archive: {
            ids: p.entry_ids,
            event: { ...this.event('merged', userId, CURATOR_REASON.merged), related_ids: [mergedId] },
          },
        });
        merges.push({
          kept_id: mergedId,
          merged_ids: p.entry_ids,
          content: merged.content,
          similarity: p.similarity ?? 0,
        });
        removed += p.entry_ids.length;
      } else if (p.reason === 'conflict') {
        // The user picks the side to archive: exactly one of the two.
        const picked = p.entry_ids.filter((id) => archiveIds.has(id));
        const [side] = picked;
        if (picked.length !== 1 || side === undefined) {
          throw new AppError(
            'conflict_side_required',
            'Pick exactly one side of a conflict to archive',
            422,
            { proposal_id: p.id },
          );
        }
        const kept = p.entry_ids.filter((id) => id !== side);
        steps.push({
          archive: { ids: [side], event: { ...this.event('archived', userId, CURATOR_REASON.conflict), related_ids: kept } },
        });
        removed += 1;
      } else {
        steps.push({ archive: { ids: p.entry_ids, event: this.event('archived', userId, CURATOR_REASON.stale) } });
        removed += p.entry_ids.length;
      }
      for (const id of p.entry_ids) consumed.add(id);
      applied.push(p);
    }

    if (steps.length > 0) await this.deps.store.applyCurator(workspaceId, { steps });
    return {
      scanned: report.scanned,
      proposals: applied,
      merges,
      removed,
      dry_run: false,
      generated_at: now.toISOString(),
    };
  }

  // ----------------------------------------------------------------- helpers

  private event(action: MemoryEvent['action'], by: string, reason: string | null): MemoryEvent {
    return { action, at: this.deps.clock.now().toISOString(), by, reason, related_ids: [] };
  }

  private changed(): AppError {
    return new AppError('memory_changed', 'Memory changed after the dry run; run the curator again', 409);
  }

  private cleanContent(content: string): string {
    const cleaned = this.deps.redact(content).trim();
    if (cleaned.length === 0) throw new ValidationError('Content must not be empty');
    return cleaned.length > CONTENT_MAX ? cleaned.slice(0, CONTENT_MAX) : cleaned;
  }

  private async require(workspaceId: string, id: string): Promise<MemoryEntry> {
    const entry = await this.deps.store.getById(workspaceId, id);
    if (!entry) throw new NotFoundError('Memory entry not found');
    return entry;
  }

  /** Re-ranks the best keyword matches by cosine similarity with one batch embedding call; null → keep keyword order. */
  private async rankSemantically(q: string, entries: MemoryEntry[]): Promise<MemoryEntry[] | null> {
    const head = entries.slice(0, SEARCH_RANK_LIMIT);
    const vectors = await this.deps.embed([q, ...head.map((e) => e.content)]);
    const [query, ...rest] = vectors ?? [];
    if (!query || rest.length !== head.length) return null;
    const order = rankByCosine(query, rest);
    return [...order.map((i) => head[i]).filter((e): e is MemoryEntry => !!e), ...entries.slice(SEARCH_RANK_LIMIT)];
  }
}
