import { describe, expect, it } from 'vitest';
import type {
  BlastRadiusResponse,
  GitHubClient,
  LLMProvider,
  PrBriefRecord,
  PrDetail,
  PrIntentState,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { ConfigError, ExternalServiceError, ValidationError } from '../src/platform/errors.js';
import { BriefService } from '../src/modules/brief/service.js';
import type {
  BriefDocsSource,
  BriefPrFile,
  BriefPull,
  BriefPullSnapshot,
  BriefServiceDeps,
  BriefStore,
} from '../src/modules/brief/ports.js';

const PR = 'pr1';
const WS = 'ws1';
const patchOf = (starts: number[]) =>
  starts.map((s) => `@@ -${s},1 +${s},2 @@ fn\n+SENTINEL_BODY_${s}\n`).join('');
const file = (path: string, starts = [10]): BriefPrFile => ({ path, additions: 2, deletions: 1, patch: patchOf(starts) });

const emptyBlast = (over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse => ({
  changed_symbols: [],
  downstream: [],
  summary: 'none',
  counts: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: 'sha1',
  ...over,
});

const goodAnswer = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'security', title: 'Risky', explanation: 'Because.', severity: 'high', file_refs: ['src/a.ts:10'] }],
  review_focus: [{ file: 'src/a.ts', line: 10, reason: 'start here' }],
};

interface Opts {
  files?: BriefPrFile[];
  headSha?: string;
  detail?: Partial<PrDetail> | 'down';
  intent?: PrIntentState | 'throw';
  blast?: BlastRadiusResponse | 'throw';
  docs?: BriefDocsSource;
  llm?: (req: StructuredRequest<unknown>) => Promise<StructuredResult<unknown>>;
  stored?: PrBriefRecord | null;
  getLlmThrows?: Error;
}

function build(o: Opts = {}) {
  let files = o.files ?? [file('src/a.ts')];
  let headSha = o.headSha ?? 'sha1';
  let stored: PrBriefRecord | null = o.stored ?? null;
  const saves: PrBriefRecord[] = [];
  const refreshes: BriefPullSnapshot[] = [];
  const llmCalls: StructuredRequest<unknown>[] = [];
  const logs: Record<string, unknown>[] = [];
  const pull = (): BriefPull => ({
    id: PR,
    workspaceId: WS,
    repoId: 'r1',
    repo: { owner: 'o', name: 'n' },
    number: 7,
    title: 'T',
    body: 'Body',
    base: 'main',
    branch: 'feat',
    headSha,
    filesCount: files.length,
  });
  const store: BriefStore = {
    getPull: async (ws, id) => (ws === WS && id === PR ? pull() : undefined),
    getPrFiles: async () => files,
    refreshPull: async (_id, s) => {
      refreshes.push(s);
      files = s.files;
      headSha = s.headSha;
    },
    getBrief: async () => stored,
    saveBrief: async (_id, r) => {
      saves.push(r);
      stored = r;
    },
    getLatestReview: async () => null,
  };
  const llm: LLMProvider = {
    id: 'openrouter',
    listModels: async () => [],
    complete: async () => {
      throw new Error('unused');
    },
    embed: async () => [],
    completeStructured: (async (req: StructuredRequest<unknown>) => {
      llmCalls.push(req);
      if (o.llm) return o.llm(req);
      return { data: goodAnswer, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.01, raw: '', attempts: 1 };
    }) as LLMProvider['completeStructured'],
  };
  const gh = {
    getPullRequest: async (): Promise<PrDetail> => {
      if (o.detail === 'down') throw new Error('github down');
      return {
        number: 7,
        title: 'New title',
        author: 'a',
        branch: 'feat',
        base: 'main',
        head_sha: 'sha2',
        additions: 5,
        deletions: 1,
        files_count: 1,
        status: 'open',
        body: 'New body',
        files: [file('src/b.ts', [20])],
        commits: [],
        ...(o.detail ?? {}),
      } as PrDetail;
    },
  } as unknown as GitHubClient;
  const deps: BriefServiceDeps = {
    store,
    intent: {
      get: async () => {
        if (o.intent === 'throw') throw new Error('x');
        return o.intent ?? { pr_id: PR, current_head_sha: headSha, stale: false, record: null };
      },
    },
    blast: {
      getForPull: async () => {
        if (o.blast === 'throw') throw new Error('x');
        return o.blast ?? emptyBlast();
      },
    },
    docs: o.docs ?? { attachedPathsByAgent: async () => null, readDocument: async () => ({ ok: false, reason: 'not_found' }) },
    resolveModel: async () => ({ provider: 'openrouter', model: 'm-risk' }),
    getLlm: async () => {
      if (o.getLlmThrows) throw o.getLlmThrows;
      return llm;
    },
    getGitHub: async () => gh,
    verbose: false,
  };
  const svc = new BriefService(deps);
  const ctx = { correlationId: 'c1', logger: { info: (obj: unknown) => void logs.push(obj as Record<string, unknown>) } };
  return { svc, ctx, saves, refreshes, llmCalls, logs, getStored: () => stored };
}

const briefLines = (logs: Record<string, unknown>[]) => logs.filter((l) => l.event === 'brief.llm');

describe('BriefService', () => {
  it('get never calls the LLM and reports stale when the head SHA differs', async () => {
    const t = build({ stored: { head_sha: 'old' } as PrBriefRecord });
    const state = await t.svc.get(WS, PR);
    expect(state.stale).toBe(true);
    expect(state.current_head_sha).toBe('sha1');
    expect(t.llmCalls).toHaveLength(0);
    await expect(t.svc.get('other', PR)).rejects.toMatchObject({ statusCode: 404 });
    expect((await build().svc.get(WS, PR)).record).toBeNull();
  });

  it('generate replaces the stored record; generated_at changes', async () => {
    const t = build();
    const a = await t.svc.generate(WS, PR, t.ctx);
    await new Promise((r) => setTimeout(r, 5));
    const b = await t.svc.generate(WS, PR, t.ctx);
    expect(a.stale).toBe(false);
    expect(b.record?.generated_at).not.toBe(a.record?.generated_at);
    expect(t.getStored()).toBe(b.record);
    expect(t.saves).toHaveLength(2);
  });

  it('uses the risk_brief provider and model and records both; request options are fixed and patch bodies never leave', async () => {
    const t = build({ files: [file('src/a.ts', [10, 30])] });
    const s = await t.svc.generate(WS, PR, { ...t.ctx });
    expect(s.record?.provider).toBe('openrouter');
    expect(s.record?.model).toBe('m-risk');
    const req = t.llmCalls[0]!;
    expect(req).toMatchObject({ model: 'm-risk', maxTokens: 4000, timeoutMs: 60000, maxRetries: 1 });
    expect(req.messages.map((m) => m.content).join('')).not.toContain('SENTINEL_BODY');
  });

  it('emits exactly one brief.llm line on success (reasks 0|1) and on failure, with no text fields', async () => {
    const ok = build({
      detail: 'down',
      llm: async (req) => ({ data: goodAnswer, model: req.model, tokensIn: 1, tokensOut: 2, costUsd: null, raw: '', attempts: 2 }),
    });
    await ok.svc.generate(WS, PR, ok.ctx);
    const [line] = briefLines(ok.logs);
    expect(briefLines(ok.logs)).toHaveLength(1);
    expect(line).toMatchObject({
      event: 'brief.llm', calls: 1, reasks: 1, provider: 'openrouter', model: 'm-risk',
      tokensIn: 1, tokensOut: 2, costUsd: null, droppedRisks: 0, droppedFocus: 0, correlationId: 'c1', prId: PR,
    });
    expect(line).toHaveProperty('durationMs');
    expect(line).toHaveProperty('trimSteps');
    expect(line).toHaveProperty('estInputTokens');
    expect(JSON.stringify(line)).not.toContain('Adds a thing');

    const bad = build({ llm: async () => { throw new Error('boom'); } });
    await expect(bad.svc.generate(WS, PR, bad.ctx)).rejects.toBeInstanceOf(ExternalServiceError);
    expect(briefLines(bad.logs)).toHaveLength(1);
    expect(briefLines(bad.logs)[0]).toMatchObject({ calls: 1, reasks: 0, ok: false });
  });

  it('refreshes head SHA and files from GitHub; GitHub down uses the stored SHA and files', async () => {
    const t = build();
    const s = await t.svc.generate(WS, PR, t.ctx);
    expect(t.refreshes).toHaveLength(1);
    expect(s.record?.head_sha).toBe('sha2');
    expect(s.current_head_sha).toBe('sha2');
    const prompt = t.llmCalls[0]!.messages.map((m) => m.content).join('\n');
    expect(prompt).toContain('src/b.ts');
    expect(prompt).toContain('20-21');
    expect(prompt).not.toContain('src/a.ts');

    const down = build({ detail: 'down' });
    const d = await down.svc.generate(WS, PR, down.ctx);
    expect(down.refreshes).toHaveLength(0);
    expect(d.record?.head_sha).toBe('sha1');
    expect(down.llmCalls[0]!.messages.map((m) => m.content).join('\n')).toContain('src/a.ts');
  });

  it('drops a focus line that is only in range 16 (the model never saw it)', async () => {
    const starts = Array.from({ length: 16 }, (_, i) => 10 + i * 10);
    const t = build({
      files: [file('src/a.ts', starts)],
      detail: 'down',
      llm: async (req) => ({
        data: { ...goodAnswer, review_focus: [{ file: 'src/a.ts', line: 160, reason: 'r' }, { file: 'src/a.ts', line: 10, reason: 'ok' }] },
        model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0, raw: '', attempts: 1,
      }),
    });
    const s = await t.svc.generate(WS, PR, t.ctx);
    expect(s.record?.review_focus.map((f) => f.line)).toEqual([10]);
    expect(briefLines(t.logs)[0]).toMatchObject({ droppedFocus: 1 });
  });

  it('still generates and names: no intent, stale intent, blast throw, blast index_failed, no docs, unreadable doc, 100 of 132 files', async () => {
    const intent: PrIntentState = {
      pr_id: PR, current_head_sha: 'sha1', stale: true,
      record: { intent: 'i', in_scope: [], out_of_scope: [], confidence: 'high', missing_context: [], sources: [], head_sha: 'old', provider: null, model: null, derived_at: 'x' },
    };
    const kinds = (r: PrBriefRecord | null | undefined) => Object.fromEntries((r?.inputs ?? []).map((i) => [i.kind, i]));

    const none = await build().svc.generate(WS, PR, build().ctx);
    expect(kinds(none.record).intent!.status).toBe('missing');
    expect(kinds(none.record).specs!.status).toBe('missing');

    const stale = build({ intent });
    expect(kinds((await stale.svc.generate(WS, PR, stale.ctx)).record).intent!.status).toBe('stale');

    const bt = build({ blast: 'throw' });
    const r1 = await bt.svc.generate(WS, PR, bt.ctx);
    expect(kinds(r1.record).blast!.status).toBe('missing');
    expect(r1.record?.blast).toBeNull();

    const bf = build({ blast: emptyBlast({ degraded: true, reason: 'index_failed' }) });
    expect(kinds((await bf.svc.generate(WS, PR, bf.ctx)).record).blast!.status).toBe('degraded');

    const docs = build({
      docs: {
        attachedPathsByAgent: async () => [{ agentId: 'a', agentName: 'A', paths: ['docs/x.md', 'docs/y.md'] }],
        readDocument: async (_w, _r, p) => (p === 'docs/x.md' ? { ok: true, text: 'doc' } : { ok: false, reason: 'unreadable' }),
      },
    });
    const dr = kinds((await docs.svc.generate(WS, PR, docs.ctx)).record);
    expect(dr.specs!.status).toBe('degraded');
    expect(dr.specs!.detail).toContain('docs/y.md');

    const many = Array.from({ length: 132 }, (_, i) => file(`src/f${String(i).padStart(3, '0')}.ts`));
    const big = build({ files: many.slice(0, 5), detail: { files: many, files_count: 132 } });
    const bk = kinds((await big.svc.generate(WS, PR, big.ctx)).record);
    expect(bk.diff_stats!.status).toBe('truncated');
    expect(bk.diff_stats!.detail).toContain('100 of 132');
  });

  it('no key -> ConfigError with 0 LLM calls; plain Error, ExternalServiceError and timeout -> 502; store unchanged', async () => {
    const prev = { head_sha: 'old' } as PrBriefRecord;
    const nokey = build({ stored: prev, getLlmThrows: new ConfigError('no key') });
    await expect(nokey.svc.generate(WS, PR, nokey.ctx)).rejects.toBeInstanceOf(ConfigError);
    expect(nokey.llmCalls).toHaveLength(0);
    expect(nokey.saves).toHaveLength(0);
    expect(nokey.getStored()).toBe(prev);

    for (const err of [new Error('plain'), new ExternalServiceError('openai'), Object.assign(new Error('timed out'), { name: 'TimeoutError' })]) {
      const t = build({ stored: prev, llm: async () => { throw err; } });
      await expect(t.svc.generate(WS, PR, t.ctx)).rejects.toMatchObject({ statusCode: 502 });
      expect(t.saves).toHaveLength(0);
      expect(t.getStored()).toBe(prev);
    }
  });

  it('0 known files -> 422 with no LLM call', async () => {
    const t = build({ files: [], detail: 'down' });
    await expect(t.svc.generate(WS, PR, t.ctx)).rejects.toBeInstanceOf(ValidationError);
    expect(t.llmCalls).toHaveLength(0);
    expect(t.saves).toHaveLength(0);
  });

  it('a maximal record serialises to at most 128 KB', async () => {
    const answer = {
      summary: 'x'.repeat(600),
      risks: Array.from({ length: 6 }, (_, i) => ({
        kind: 'k', title: 'y'.repeat(120), explanation: 'z'.repeat(600), severity: 'high',
        file_refs: [`src/a.ts:${i + 1}`],
      })),
      review_focus: Array.from({ length: 8 }, (_, i) => ({ file: 'src/a.ts', line: 10 + (i % 2), reason: `r${i}`.padEnd(200, 'r') })),
    };
    const t = build({
      blast: emptyBlast({
        changed_symbols: Array.from({ length: 200 }, (_, i) => ({ name: `s${i}`, file: 'src/a.ts', kind: 'function' })),
      }),
      llm: async (req) => ({ data: answer, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0, raw: '', attempts: 1 }),
    });
    const s = await t.svc.generate(WS, PR, t.ctx);
    expect(JSON.stringify(s.record).length).toBeLessThanOrEqual(128 * 1024);
  });
});
