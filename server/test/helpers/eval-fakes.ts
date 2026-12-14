import type {
  ChatMessage,
  CompletionRequest,
  CompletionResult,
  EvalCase,
  EvalCaseResult,
  EvalCaseSummary,
  EvalRunSummary,
  LLMProvider,
  ModelInfo,
  Review,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import type {
  EvalAgentConfig,
  EvalAgentSource,
  EvalAgentSummary,
  EvalCasePatchValues,
  EvalCaseStore,
  EvalDiffSource,
  EvalFinding,
  EvalFindingSource,
  EvalOwnerRef,
  EvalRunFinish,
  EvalRunStore,
  EvalSkill,
  EvalSkillSource,
  NewEvalCase,
  NewEvalCaseRun,
  NewEvalRun,
  SnapshotCase,
  StoredCaseRunResult,
  StoredEvalRun,
} from '../../src/modules/eval/ports.js';
import { MAX_CASES_PER_AGENT } from '../../src/modules/eval/constants.js';
import { toOwner } from '../../src/modules/eval/domain/owner.js';
import { finalizeStaleRun } from '../../src/modules/eval/repository.js';

/** In-memory fakes for the eval ports (service tests, no Docker). All workspace-scoped. */

interface StoredCase {
  workspaceId: string;
  sourceFindingId: string | null;
  value: EvalCase;
}

let idCounter = 0;
const nextId = (prefix: string): string => `${prefix}-${String(++idCounter).padStart(4, '0')}`;

export class FakeCaseStore implements EvalCaseStore {
  private readonly rows: StoredCase[] = [];
  /** Test helper: insert a ready-made case without the port's conflict check. */
  seed(workspaceId: string, value: EvalCase, sourceFindingId: string | null = null): void {
    this.rows.push({ workspaceId, sourceFindingId, value });
  }
  private scoped(workspaceId: string, ownerRef: EvalOwnerRef): StoredCase[] {
    const owner = toOwner(ownerRef);
    return this.rows.filter(
      (r) =>
        r.workspaceId === workspaceId &&
        (owner.kind === 'agent' ? r.value.agent_id === owner.id : r.value.skill_id === owner.id),
    );
  }
  async countByOwner(workspaceId: string, owner: EvalOwnerRef): Promise<number> {
    return this.scoped(workspaceId, owner).length;
  }
  async findIdBySource(workspaceId: string, agentId: string, findingId: string): Promise<string | null> {
    return this.scoped(workspaceId, agentId).find((r) => r.sourceFindingId === findingId)?.value.id ?? null;
  }
  async insert(
    values: NewEvalCase,
    maxCases: number = MAX_CASES_PER_AGENT,
  ): Promise<EvalCase | { conflictCaseId: string } | { limitReached: true }> {
    const owner = values.skillId ? toOwner({ kind: 'skill', id: values.skillId }) : toOwner(values.agentId!);
    if (values.sourceFindingId !== null && owner.kind === 'agent') {
      const existing = await this.findIdBySource(values.workspaceId, owner.id, values.sourceFindingId);
      if (existing) return { conflictCaseId: existing };
    }
    if (this.scoped(values.workspaceId, owner).length >= maxCases) return { limitReached: true };
    const at = values.now.toISOString();
    const value: EvalCase = {
      id: nextId('case'),
      agent_id: owner.kind === 'agent' ? owner.id : null,
      skill_id: owner.kind === 'skill' ? owner.id : null,
      name: values.name,
      expectation: values.expectation,
      source: values.source,
      notes: values.notes,
      created_at: at,
      updated_at: at,
      last_result: null,
      input: values.input,
    };
    this.rows.push({ workspaceId: values.workspaceId, sourceFindingId: values.sourceFindingId, value });
    return value;
  }
  async list(workspaceId: string, owner: EvalOwnerRef): Promise<EvalCaseSummary[]> {
    return this.scoped(workspaceId, owner)
      .map((r) => r.value)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(({ input: _input, ...summary }) => ({ ...summary, last_result: null }));
  }
  async get(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<EvalCase | null> {
    return this.scoped(workspaceId, owner).find((r) => r.value.id === caseId)?.value ?? null;
  }
  async update(
    workspaceId: string,
    owner: EvalOwnerRef,
    caseId: string,
    patch: EvalCasePatchValues,
    now: Date,
  ): Promise<EvalCase | null> {
    const row = this.scoped(workspaceId, owner).find((r) => r.value.id === caseId);
    if (!row) return null;
    row.value = {
      ...row.value,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.expectation !== undefined ? { expectation: patch.expectation } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.input !== undefined ? { input: patch.input } : {}),
      updated_at: now.toISOString(),
    };
    return row.value;
  }
  async remove(workspaceId: string, owner: EvalOwnerRef, caseId: string): Promise<boolean> {
    const row = this.scoped(workspaceId, owner).find((r) => r.value.id === caseId);
    if (!row) return false;
    this.rows.splice(this.rows.indexOf(row), 1);
    return true;
  }
  async snapshot(workspaceId: string, owner: EvalOwnerRef): Promise<SnapshotCase[]> {
    return this.scoped(workspaceId, owner)
      .map((r) => ({ id: r.value.id, name: r.value.name, expectation: r.value.expectation, input: r.value.input }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}

interface StoredRun {
  workspaceId: string;
  /** Set when the run belongs to a skill (executed by `stored.summary.agent_id`). */
  skillId: string | null;
  stored: StoredEvalRun;
}

export class FakeRunStore implements EvalRunStore {
  private readonly rows: StoredRun[] = [];
  /** Test helper: add a run in any state (agent-owned unless `skillId` is given). */
  seed(workspaceId: string, stored: StoredEvalRun, skillId: string | null = null): void {
    this.rows.push({ workspaceId, skillId, stored });
  }
  /** Test helper: every stored run, any owner and kind. */
  all(): { skillId: string | null; stored: StoredEvalRun }[] {
    return this.rows.map((r) => ({ skillId: r.skillId, stored: r.stored }));
  }
  private ofOwner(workspaceId: string, ownerRef: EvalOwnerRef): StoredRun[] {
    const owner = toOwner(ownerRef);
    return this.rows.filter(
      (r) =>
        r.workspaceId === workspaceId &&
        (owner.kind === 'agent' ? r.skillId === null && r.stored.summary.agent_id === owner.id : r.skillId === owner.id),
    );
  }
  private static isSuite(r: StoredRun): boolean {
    return (r.stored.kind ?? 'suite') === 'suite';
  }
  private summaryOf(values: NewEvalRun): EvalRunSummary {
    return {
      id: nextId('run'),
      agent_id: values.agentId,
      agent_name: values.agentName,
      status: 'running',
      error: null,
      started_at: values.startedAt.toISOString(),
      finished_at: null,
      progress: { done: 0, total: values.cases.length },
      agent_version: values.config.agent_version,
      provider: values.config.provider,
      model: values.config.model,
      dataset: { version: values.datasetVersion, short: values.datasetVersion.slice(0, 8), cases: values.cases.length },
      metrics: null,
      cost_usd: null,
      tokens_in: 0,
      tokens_out: 0,
      duration_ms: null,
    };
  }
  async insertRunning(values: NewEvalRun): Promise<EvalRunSummary | null> {
    if (await this.hasRunning(values.workspaceId, values.agentId)) return null;
    const summary = this.summaryOf(values);
    this.rows.push({
      workspaceId: values.workspaceId,
      skillId: values.skillId ?? null,
      stored: { kind: 'suite', summary, config: values.config, cases: values.cases, results: [] },
    });
    return summary;
  }
  async insertCaseRun(values: NewEvalCaseRun): Promise<EvalRunSummary> {
    const { finish } = values;
    const summary: EvalRunSummary = {
      ...this.summaryOf(values),
      status: finish.status,
      error: finish.error,
      finished_at: finish.finishedAt.toISOString(),
      progress: { done: 1, total: values.cases.length },
      metrics: finish.metrics,
      cost_usd: finish.costUsd,
      tokens_in: finish.tokensIn,
      tokens_out: finish.tokensOut,
      duration_ms: finish.durationMs,
    };
    this.rows.push({
      workspaceId: values.workspaceId,
      skillId: values.skillId ?? null,
      stored: { kind: 'case', summary, config: values.config, cases: values.cases, results: [values.result] },
    });
    return summary;
  }
  async hasRunning(workspaceId: string, agentId: string): Promise<boolean> {
    return this.rows.some(
      (r) => r.workspaceId === workspaceId && r.stored.summary.agent_id === agentId && r.stored.summary.status === 'running',
    );
  }
  async appendResult(runId: string, result: EvalCaseResult): Promise<void> {
    const row = this.rows.find((r) => r.stored.summary.id === runId);
    if (!row) return;
    row.stored.results.push(result);
    row.stored.summary = {
      ...row.stored.summary,
      progress: { ...row.stored.summary.progress, done: row.stored.summary.progress.done + 1 },
    };
  }
  async finish(runId: string, values: EvalRunFinish): Promise<void> {
    const row = this.rows.find((r) => r.stored.summary.id === runId);
    if (!row || row.stored.summary.status !== 'running') return;
    row.stored.summary = {
      ...row.stored.summary,
      status: values.status,
      error: values.error,
      finished_at: values.finishedAt.toISOString(),
      metrics: values.metrics,
      cost_usd: values.costUsd,
      tokens_in: values.tokensIn,
      tokens_out: values.tokensOut,
      duration_ms: values.durationMs,
    };
  }
  async finishStale(workspaceId: string, ownerRef: EvalOwnerRef, olderThan: Date): Promise<void> {
    const owner = toOwner(ownerRef);
    for (const row of this.rows) {
      const s = row.stored.summary;
      // An agent reconciles every run it executes; a skill its own runs.
      const mine = owner.kind === 'agent' ? s.agent_id === owner.id : row.skillId === owner.id;
      if (row.workspaceId !== workspaceId || !mine || s.status !== 'running') continue;
      if (new Date(s.started_at).getTime() > olderThan.getTime()) continue;
      const { finish, results } = finalizeStaleRun(row.stored);
      row.stored.results = results;
      row.stored.summary = {
        ...s,
        status: finish.status,
        error: finish.error,
        finished_at: finish.finishedAt.toISOString(),
        progress: { ...s.progress, done: results.length },
        metrics: finish.metrics,
        cost_usd: finish.costUsd,
        tokens_in: finish.tokensIn,
        tokens_out: finish.tokensOut,
        duration_ms: finish.durationMs,
      };
    }
  }
  private newestFirst(rows: StoredRun[]): StoredRun[] {
    return [...rows].sort((a, b) => b.stored.summary.started_at.localeCompare(a.stored.summary.started_at));
  }
  async list(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<EvalRunSummary[]> {
    return this.newestFirst(this.ofOwner(workspaceId, owner).filter(FakeRunStore.isSuite))
      .slice(0, limit)
      .map((r) => r.stored.summary);
  }
  async get(workspaceId: string, owner: EvalOwnerRef, runId: string): Promise<StoredEvalRun | null> {
    return this.ofOwner(workspaceId, owner).find((r) => r.stored.summary.id === runId)?.stored ?? null;
  }
  /** Fake semantics: the owner's newest `suite` run that is no longer `running` (completed or failed). */
  async latestFinished(workspaceId: string, owner: EvalOwnerRef): Promise<StoredEvalRun | null> {
    return (
      this.newestFirst(
        this.ofOwner(workspaceId, owner).filter((r) => FakeRunStore.isSuite(r) && r.stored.summary.status !== 'running'),
      )[0]?.stored ?? null
    );
  }
  async latestCaseRuns(workspaceId: string, owner: EvalOwnerRef, limit: number): Promise<StoredCaseRunResult[]> {
    return this.newestFirst(this.ofOwner(workspaceId, owner).filter((r) => r.stored.kind === 'case'))
      .slice(0, limit)
      .flatMap((r) => {
        const result = r.stored.results[0];
        const s = r.stored.summary;
        return result ? [{ runId: s.id, finishedAt: s.finished_at ?? s.started_at, result }] : [];
      });
  }
  async recent(workspaceId: string, limit: number): Promise<EvalRunSummary[]> {
    return this.newestFirst(
      this.rows.filter((r) => r.workspaceId === workspaceId && r.skillId === null && FakeRunStore.isSuite(r)),
    )
      .slice(0, limit)
      .map((r) => r.stored.summary);
  }
}

export class FakeAgentSource implements EvalAgentSource {
  private readonly rows: { workspaceId: string; config: EvalAgentConfig }[] = [];
  add(workspaceId: string, config: EvalAgentConfig): void {
    this.rows.push({ workspaceId, config });
  }
  private summary(c: EvalAgentConfig): EvalAgentSummary {
    return { id: c.id, name: c.name, model: c.model, enabled: c.enabled };
  }
  async get(workspaceId: string, agentId: string): Promise<EvalAgentSummary | null> {
    const row = this.rows.find((r) => r.workspaceId === workspaceId && r.config.id === agentId);
    return row ? this.summary(row.config) : null;
  }
  async getConfig(workspaceId: string, agentId: string): Promise<EvalAgentConfig | null> {
    return this.rows.find((r) => r.workspaceId === workspaceId && r.config.id === agentId)?.config ?? null;
  }
  async list(workspaceId: string): Promise<EvalAgentSummary[]> {
    return this.rows.filter((r) => r.workspaceId === workspaceId).map((r) => this.summary(r.config));
  }
}

export class FakeSkillSource implements EvalSkillSource {
  private readonly rows: { workspaceId: string; skill: EvalSkill }[] = [];
  add(workspaceId: string, skill: EvalSkill): void {
    this.rows.push({ workspaceId, skill });
  }
  async get(workspaceId: string, skillId: string): Promise<EvalSkill | null> {
    return this.rows.find((r) => r.workspaceId === workspaceId && r.skill.id === skillId)?.skill ?? null;
  }
}

export class FakeFindingSource implements EvalFindingSource {
  private readonly rows: { workspaceId: string; finding: EvalFinding }[] = [];
  add(workspaceId: string, finding: EvalFinding): void {
    this.rows.push({ workspaceId, finding });
  }
  async get(workspaceId: string, findingId: string): Promise<EvalFinding | null> {
    return this.rows.find((r) => r.workspaceId === workspaceId && r.finding.id === findingId)?.finding ?? null;
  }
}

export class FakeDiffSource implements EvalDiffSource {
  /** Keyed by finding id; a missing key means "DevDigest has no diff". */
  private readonly diffs = new Map<string, string>();
  set(findingId: string, diff: string): void {
    this.diffs.set(findingId, diff);
  }
  async fileDiff(finding: EvalFinding): Promise<string | null> {
    return this.diffs.get(finding.id) ?? null;
  }
}

export interface SpyLlmOptions {
  costUsd?: number | null;
  tokensIn?: number;
  tokensOut?: number;
}

/** Records every `completeStructured` request and answers through an injected callback (a Review, or an Error to throw). */
export class SpyLlm implements LLMProvider {
  readonly id = 'openai' as const;
  /** Every completeStructured request, in call order. */
  readonly calls: StructuredRequest<unknown>[] = [];
  /** The messages of each call, in call order. */
  readonly messages: ChatMessage[][] = [];

  constructor(
    private readonly respond: (req: StructuredRequest<unknown>) => Review | Error | Promise<Review | Error>,
    private readonly opts: SpyLlmOptions = {},
  ) {}

  async listModels(): Promise<ModelInfo[]> {
    return [];
  }
  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return { text: '', model: req.model, tokensIn: 0, tokensOut: 0, costUsd: null };
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const asUnknown = req as unknown as StructuredRequest<unknown>;
    this.calls.push(asUnknown);
    this.messages.push(req.messages);
    const out = await this.respond(asUnknown);
    if (out instanceof Error) throw out;
    return {
      data: out as unknown as T,
      model: req.model,
      tokensIn: this.opts.tokensIn ?? 100,
      tokensOut: this.opts.tokensOut ?? 50,
      costUsd: this.opts.costUsd === undefined ? 0.001 : this.opts.costUsd,
      raw: JSON.stringify(out),
      attempts: 1,
    };
  }
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }
}

/** `background` port for tests: collects tasks; `flush()` awaits all of them (including ones queued meanwhile). */
export function collectBackground(): { background: (task: () => Promise<void>) => void; flush(): Promise<void> } {
  const pending: Promise<void>[] = [];
  return {
    background: (task) => {
      pending.push(task());
    },
    async flush() {
      while (pending.length > 0) {
        await Promise.all(pending.splice(0, pending.length));
      }
    },
  };
}
