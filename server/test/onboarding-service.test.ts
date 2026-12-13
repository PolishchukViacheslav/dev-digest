import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  ONBOARDING_SECTION_TITLES,
  type FeatureModelChoice,
  type LLMProvider,
  type OnboardingTour,
  type StructuredRequest,
  type StructuredResult,
} from '@devdigest/shared';
import { ConfigError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';
import { OnboardingService, classifyModelError } from '../src/modules/onboarding/service.js';
import type {
  OnboardingCloneReader,
  OnboardingIndex,
  OnboardingRepo,
  OnboardingStore,
} from '../src/modules/onboarding/ports.js';

const WS = 'ws1';
const REPO = 'r1';
const SENT_README = 'SENTINEL_README_TEXT';
const SENT_SCRIPT = 'SENTINEL_SCRIPT_TEXT';
const SENT_ANSWER = 'SENTINEL_ANSWER_TEXT';
const CHOICE: FeatureModelChoice = { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' };

const ANSWER = {
  architecture: { body: `A small service. ${SENT_ANSWER}`, diagram: null },
  critical_paths: [],
  reading_path: [{ path: 'src/a.ts', why: `Entry point. ${SENT_ANSWER}` }],
  run_locally: [],
  first_tasks: [],
};

const repoRow: OnboardingRepo = {
  id: REPO,
  workspaceId: WS,
  owner: 'o',
  name: 'n',
  fullName: 'o/n',
  defaultBranch: 'main',
  clonePath: '/clone',
};

interface Opts {
  clonePresent?: boolean;
  ranked?: Array<{ path: string; rank: number }>;
  status?: string;
  sha?: string;
  stored?: OnboardingTour | null;
  getLlmThrows?: Error;
  llm?: (req: StructuredRequest<unknown>) => Promise<StructuredResult<unknown>>;
  saveThrows?: Error;
}

const ok = (data: unknown, over: Partial<StructuredResult<unknown>> = {}): StructuredResult<unknown> => ({
  data,
  model: CHOICE.model,
  tokensIn: 1200,
  tokensOut: 800,
  costUsd: 0.002,
  raw: '',
  attempts: 1,
  ...over,
});

function build(o: Opts = {}) {
  let stored: OnboardingTour | null = o.stored ?? null;
  let sha = o.sha ?? 'sha1';
  const saves: OnboardingTour[] = [];
  const llmCalls: StructuredRequest<unknown>[] = [];
  const cloneCalls: string[] = [];
  const indexCalls: string[] = [];
  const lines: Array<Record<string, unknown>> = [];

  const store: OnboardingStore = {
    getRepo: async (ws, id) => (ws === WS && id === REPO ? repoRow : undefined),
    getTour: async () => stored,
    saveTour: async (_id, tour) => {
      if (o.saveThrows) throw o.saveThrows;
      stored = tour;
      saves.push(tour);
    },
  };
  const ranked = o.ranked ?? [{ path: 'src/a.ts', rank: 0.9 }];
  const idx = <T>(name: string, v: T) => async () => {
    indexCalls.push(name);
    return v;
  };
  const index: OnboardingIndex = {
    getIndexState: async () => {
      indexCalls.push('getIndexState');
      return { repoId: REPO, status: o.status ?? 'full', filesIndexed: ranked.length, lastIndexedSha: sha } as never;
    },
    getRankedFiles: idx('getRankedFiles', ranked),
    getCriticalPaths: idx('getCriticalPaths', [] as never),
    getSymbolsInFiles: idx('getSymbolsInFiles', [] as never),
    getRepoFileFacts: idx('getRepoFileFacts', [] as never),
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: { dev: SENT_SCRIPT } }),
    'README.md': `# R\n${SENT_README}\n`,
    'pnpm-lock.yaml': '',
  };
  const clone: OnboardingCloneReader = {
    exists: async () => {
      cloneCalls.push('exists');
      return o.clonePresent ?? true;
    },
    read: async (_c, rel) => {
      cloneCalls.push(`read:${rel}`);
      return files[rel] ?? null;
    },
    isFile: async (_c, rel) => {
      cloneCalls.push(`isFile:${rel}`);
      return rel in files;
    },
  };
  const provider: LLMProvider = {
    id: 'openai',
    listModels: async () => [],
    complete: async () => {
      throw new Error('unused');
    },
    embed: async () => [],
    completeStructured: (async (req: StructuredRequest<unknown>) => {
      llmCalls.push(req);
      return o.llm ? o.llm(req) : ok(ANSWER);
    }) as LLMProvider['completeStructured'],
  };
  const svc = new OnboardingService({
    store,
    index,
    clone,
    resolveModel: async () => CHOICE,
    getLlm: async () => {
      if (o.getLlmThrows) throw o.getLlmThrows;
      return provider;
    },
    verbose: false,
  });
  const ctx = { correlationId: 'c1', logger: { info: (obj: unknown) => void lines.push(obj as Record<string, unknown>) } };
  const llmLines = () => lines.filter((l) => l.event === 'onboarding.llm');
  return {
    svc,
    ctx,
    saves,
    llmCalls,
    cloneCalls,
    indexCalls,
    llmLines,
    setSha: (s: string) => (sha = s),
    stored: () => stored,
  };
}

const KINDS = ['architecture', 'critical_paths', 'run_locally', 'reading_path', 'first_tasks'] as const;
const tour = (over: Partial<OnboardingTour> = {}): OnboardingTour => ({
  sections: KINDS.map((kind) => ({
    kind,
    title: ONBOARDING_SECTION_TITLES[kind],
    body: kind === 'architecture' ? 'stored body' : '',
    diagram: null,
    links: [],
    steps: [],
    tasks: [],
  })),
  indexed_sha: 'sha1',
  files_indexed: 1,
  generated_at: '2026-01-01T00:00:00.000Z',
  mode: 'model',
  skeleton_reason: null,
  provider: 'openrouter',
  model: CHOICE.model,
  ...over,
});

describe('OnboardingService.get', () => {
  it('never calls the LLM or the clone reader; stale when the index SHA moved, also for a null tour SHA', async () => {
    const t = build({ stored: tour(), sha: 'sha1' });
    const fresh = await t.svc.get(WS, REPO);
    expect(fresh).toMatchObject({ repo_id: REPO, current_indexed_sha: 'sha1', stale: false, not_replaced_reason: null });
    expect(fresh.tour?.mode).toBe('model');

    t.setSha('sha2');
    expect((await t.svc.get(WS, REPO)).stale).toBe(true);

    const noSha = build({ stored: tour({ mode: 'skeleton', skeleton_reason: 'index_missing', indexed_sha: null, provider: null, model: null }), sha: 'sha9' });
    expect((await noSha.svc.get(WS, REPO)).stale).toBe(true);

    const never = build({ stored: null, sha: '' });
    expect(await never.svc.get(WS, REPO)).toMatchObject({ tour: null, current_indexed_sha: null, stale: false });

    for (const x of [t, noSha, never]) {
      expect(x.llmCalls).toHaveLength(0);
      expect(x.cloneCalls).toHaveLength(0);
      expect(x.indexCalls.every((c) => c === 'getIndexState')).toBe(true);
    }
  });
});

describe('OnboardingService.generate', () => {
  it('model path: exactly 1 completeStructured with the resolved provider and model; record holds both; a second generate replaces generated_at', async () => {
    const t = build();
    const first = await t.svc.generate(WS, REPO, t.ctx);
    expect(t.llmCalls).toHaveLength(1);
    expect(t.llmCalls[0]!.model).toBe(CHOICE.model);
    expect(first.tour).toMatchObject({ mode: 'model', provider: 'openrouter', model: CHOICE.model, skeleton_reason: null, indexed_sha: 'sha1' });
    expect(first).toMatchObject({ stale: false, not_replaced_reason: null, current_indexed_sha: 'sha1' });
    expect(t.stored()?.generated_at).toBe(first.tour!.generated_at);

    await new Promise((r) => setTimeout(r, 5));
    const second = await t.svc.generate(WS, REPO, t.ctx);
    expect(t.llmCalls).toHaveLength(2);
    expect(second.tour!.generated_at > first.tour!.generated_at).toBe(true);
    expect(t.saves).toHaveLength(2);
  });

  it('request options are temperature 0, maxTokens 8000, timeoutMs 90000, maxRetries 1', async () => {
    const t = build();
    await t.svc.generate(WS, REPO, t.ctx);
    expect(t.llmCalls[0]).toMatchObject({
      schemaName: 'OnboardingAnswer',
      temperature: 0,
      maxTokens: 8000,
      timeoutMs: 90_000,
      maxRetries: 1,
    });
  });

  const cases: Array<{
    name: string;
    opts: Opts;
    reason: string;
    calls: 0 | 1;
    reasks: number;
  }> = [
    { name: 'no clone', opts: { clonePresent: false }, reason: 'clone_missing', calls: 0, reasks: 0 },
    { name: 'no ranked file', opts: { ranked: [] }, reason: 'index_missing', calls: 0, reasks: 0 },
    { name: 'partial index', opts: { status: 'partial' }, reason: 'index_incomplete', calls: 0, reasks: 0 },
    { name: 'ConfigError', opts: { getLlmThrows: new ConfigError('no key') }, reason: 'model_not_configured', calls: 0, reasks: 0 },
    { name: 'provider throw', opts: { llm: async () => { throw new Error('socket hang up'); } }, reason: 'model_failed', calls: 1, reasks: 0 },
    {
      name: 'schema failure (typed)',
      opts: { llm: async () => { throw new ExternalServiceError('structured output rejected', { raw: '{' }); } },
      reason: 'model_invalid_output',
      calls: 1,
      reasks: 1,
    },
    {
      name: 'empty architecture body',
      opts: { llm: async () => ok({ ...ANSWER, architecture: { body: '  ', diagram: null } }) },
      reason: 'model_invalid_output',
      calls: 1,
      reasks: 0,
    },
  ];
  it.each(cases)('skeleton per reason: $name', async ({ opts, reason, calls, reasks }) => {
    const t = build(opts);
    const res = await t.svc.generate(WS, REPO, t.ctx);
    expect(res.tour).toMatchObject({ mode: 'skeleton', skeleton_reason: reason, provider: null, model: null });
    expect(res.tour!.sections.map((s) => s.kind)).toEqual([...KINDS]);
    expect(t.llmCalls).toHaveLength(calls);
    const [line] = t.llmLines();
    expect(line).toMatchObject({ calls, reasks, mode: 'skeleton', skeletonReason: reason, replaced: true });
  });

  it('classifies a model failure by error type, with the message only as a flagged fallback', async () => {
    expect(classifyModelError(new ExternalServiceError('whatever', { raw: '' }))).toEqual({ reason: 'model_invalid_output', by: 'type' });
    expect(classifyModelError(new ZodError([]))).toEqual({ reason: 'model_invalid_output', by: 'type' });
    expect(classifyModelError(new ExternalServiceError('upstream 503'))).toEqual({ reason: 'model_failed', by: null });
    expect(classifyModelError(new Error('socket hang up'))).toEqual({ reason: 'model_failed', by: null });
    expect(classifyModelError(new Error('x failed schema validation'))).toEqual({ reason: 'model_invalid_output', by: 'message' });

    const t = build({ llm: async () => { throw new Error('structured output failed schema validation'); } });
    const res = await t.svc.generate(WS, REPO, t.ctx);
    expect(res.tour?.skeleton_reason).toBe('model_invalid_output');
    expect(t.llmLines()[0]).toMatchObject({ classifiedBy: 'message', reasks: 1 });
  });

  it('skeleton while a model tour is stored → store unchanged, not_replaced_reason set, replaced false', async () => {
    const stored = tour();
    const t = build({ stored, llm: async () => { throw new Error('boom'); } });
    const res = await t.svc.generate(WS, REPO, t.ctx);
    expect(t.saves).toHaveLength(0);
    expect(t.stored()).toBe(stored);
    expect(res.tour).toBe(stored);
    expect(res.not_replaced_reason).toBe('model_failed');
    expect(t.llmLines()[0]).toMatchObject({ replaced: false, mode: 'skeleton', skeletonReason: 'model_failed' });

    // a stored skeleton is replaced by a newer skeleton
    const sk = build({ stored: tour({ mode: 'skeleton', skeleton_reason: 'clone_missing', provider: null, model: null }), clonePresent: false });
    const r2 = await sk.svc.generate(WS, REPO, sk.ctx);
    expect(sk.saves).toHaveLength(1);
    expect(r2.not_replaced_reason).toBeNull();
  });

  it('exactly one onboarding.llm line per generate with calls 1|0, reasks ≤ 1, costUsd null kept, factsMs, dropped counts, trimSteps and no prompt/fact/README/script/answer text; also when saveTour throws', async () => {
    const model = build({
      llm: async () => ok({ ...ANSWER, reading_path: [{ path: 'nope.ts', why: 'x' }, ...ANSWER.reading_path] }, { costUsd: null, attempts: 2 }),
    });
    await model.svc.generate(WS, REPO, model.ctx);
    expect(model.llmLines()).toHaveLength(1);
    const line = model.llmLines()[0]!;
    expect(line).toMatchObject({
      event: 'onboarding.llm',
      correlationId: 'c1',
      repoId: REPO,
      indexedSha: 'sha1',
      mode: 'model',
      skeletonReason: null,
      replaced: true,
      calls: 1,
      reasks: 1,
      provider: 'openrouter',
      model: CHOICE.model,
      tokensIn: 1200,
      tokensOut: 800,
      costUsd: null,
      droppedWhy: 1,
      droppedLinks: 0,
      droppedTasks: 0,
      droppedSteps: 0,
      trimSteps: [],
    });
    expect(typeof line.factsMs).toBe('number');
    expect(typeof line.estInputTokens).toBe('number');
    expect(typeof line.durationMs).toBe('number');

    const skel = build({ clonePresent: false });
    await skel.svc.generate(WS, REPO, skel.ctx);
    expect(skel.llmLines()).toHaveLength(1);
    expect(skel.llmLines()[0]).toMatchObject({ calls: 0, reasks: 0, costUsd: null, tokensIn: null });

    const boom = build({ saveThrows: new Error('db down') });
    await expect(boom.svc.generate(WS, REPO, boom.ctx)).rejects.toThrow('db down');
    expect(boom.llmLines()).toHaveLength(1);
    expect(boom.llmLines()[0]).toMatchObject({ calls: 1, costUsd: 0.002, replaced: false });

    for (const l of [...model.llmLines(), ...skel.llmLines(), ...boom.llmLines()]) {
      const text = JSON.stringify(l);
      for (const s of [SENT_README, SENT_SCRIPT, SENT_ANSWER, 'A small service', 'src/a.ts']) expect(text).not.toContain(s);
    }
  });

  it('unknown repo → 404 with 0 index or clone reads', async () => {
    const t = build();
    await expect(t.svc.generate('other-ws', REPO, t.ctx)).rejects.toBeInstanceOf(NotFoundError);
    await expect(t.svc.generate(WS, 'missing', t.ctx)).rejects.toBeInstanceOf(NotFoundError);
    await expect(t.svc.get('other-ws', REPO)).rejects.toBeInstanceOf(NotFoundError);
    expect(t.indexCalls).toHaveLength(0);
    expect(t.cloneCalls).toHaveLength(0);
    expect(t.llmCalls).toHaveLength(0);
    expect(t.llmLines()).toHaveLength(0);
  });
});
