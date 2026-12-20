// Covers:
// - the diff is loaded once and every agent starts before the first finishes (MAR-AC2)
// - one failing agent leaves the others done with their reviews stored (MAR-AC3)
// - an empty diff in a multi-run fails every agent run instead of reporting approve
// - trace memory_pulled equals the memory selection, and every agent gets the same entries (MAR-AC27)
// - a finding matching a learned dismissal is not stored and is listed as suppressed in the trace (MAR-AC29)
// - after suppression the stored verdict, score and blockers are recomputed from the findings that remain (MAR-AC29)
// - the stored trace carries prompt_tokens, calls, grounding_dropped and suppressed (MAR-AC22)
// - the stored trace and the published events hold no planted secret (MAR-AC24)
// - a run cancelled while its model call is in flight stays cancelled and stores no review
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { LLMProvider, MemoryPulled, Review, RunTrace, StructuredRequest } from '@devdigest/shared';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import { RunBus } from '../src/platform/sse.js';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import type { Container } from '../src/platform/container.js';
import type { AgentRow } from '../src/db/rows.js';

const KEY = 'gh' + 'p_' + 'abcdefghijklmnopqrstuvwxyz0123456789';

const RAW_DIFF = [
  'diff --git a/src/config.ts b/src/config.ts',
  '--- a/src/config.ts',
  '+++ b/src/config.ts',
  '@@ -10,3 +10,4 @@',
  '   port: 3000,',
  `+  githubToken: "${KEY}",`,
  '   redisUrl: x,',
].join('\n');

const finding = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  severity: 'CRITICAL',
  category: 'security',
  title: 'Hardcoded token in config',
  file: 'src/config.ts',
  start_line: 11,
  end_line: 11,
  rationale: 'secret in source',
  confidence: 0.9,
  kind: 'finding',
  ...over,
});

const review = (findings: unknown[]): Review =>
  ({ verdict: 'request_changes', summary: 'summary', score: 10, findings }) as Review;

/** Fake LLM provider at the LLMProvider seam: behaviour is chosen per model name. */
class FakeLlm implements LLMProvider {
  readonly id = 'openai' as const;
  started: string[] = [];
  finished: string[] = [];
  private gates = new Map<string, () => void>();
  constructor(
    private readonly byModel: Record<string, { review?: Review; fail?: string; gated?: boolean }>,
  ) {}
  release(model: string) {
    this.gates.get(model)?.();
  }
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    this.started.push(req.model);
    const spec = this.byModel[req.model] ?? {};
    if (spec.gated) await new Promise<void>((r) => this.gates.set(req.model, r));
    if (spec.fail) throw new Error(spec.fail);
    this.finished.push(req.model);
    const data = (spec.review ?? review([])) as unknown as T;
    return { data, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.001, raw: `raw ${KEY}`, attempts: 1 };
  }
}

const agent = (id: string, model: string): AgentRow =>
  ({
    id,
    name: `agent-${id}`,
    provider: 'openai',
    model,
    systemPrompt: 'review',
    version: 1,
    repoIntel: false,
    strategy: 'single-pass',
    ciFailOn: 'CRITICAL',
  }) as unknown as AgentRow;

const pull = { id: 'pr-1', repoId: 'repo-1', number: 7, title: 'T', body: null, base: 'main', headSha: 'sha1', workspaceId: 'ws' };
const repoRow = { id: 'repo-1', owner: 'acme', name: 'api', clonePath: null };

interface Harness {
  executor: ReviewRunExecutor;
  bus: RunBus;
  llm: FakeLlm;
  gitDiff: ReturnType<typeof vi.fn>;
  completed: Map<string, { status: string; error?: string | null; findingsCount: number; score?: number | null; blockers?: number }>;
  traces: Map<string, RunTrace>;
  insertedFindings: Map<string, unknown[]>;
  reviews: Map<string, { verdict: string; score: number }>;
  info: ReturnType<typeof vi.fn>;
  published: () => string;
}

function harness(opts: {
  llm: FakeLlm;
  rawDiff?: string;
  memory?: MemoryPulled[];
  anchors?: Array<{ memory_id: string; file: string; start_line: number; end_line: number; title: string; category: string | null; severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION' | null }>;
}): Harness {
  const bus = new RunBus();
  const completed: Harness['completed'] = new Map();
  const traces: Harness['traces'] = new Map();
  const insertedFindings: Harness['insertedFindings'] = new Map();
  const reviews: Harness['reviews'] = new Map();
  const gitDiff = vi.fn(async () => parseUnifiedDiff(opts.rawDiff ?? RAW_DIFF));
  let reviewSeq = 0;
  const repo = {
    completeAgentRun: vi.fn(async (runId: string, r: Harness['completed'] extends Map<string, infer V> ? V : never) => {
      completed.set(runId, r);
    }),
    saveRunTrace: vi.fn(async (runId: string, t: RunTrace) => {
      traces.set(runId, t);
    }),
    insertReview: vi.fn(async (r: { runId: string; verdict: string; score: number }) => {
      reviews.set(r.runId, { verdict: r.verdict, score: r.score });
      return { id: `rev-${(reviewSeq += 1)}`, runId: r.runId };
    }),
    insertFindings: vi.fn(async (reviewId: string, fs: unknown[]) => {
      insertedFindings.set(reviewId, fs);
      return fs.map((_, i) => ({ id: `${reviewId}-f${i}` }));
    }),
    markReviewed: vi.fn(async () => undefined),
    getPrFiles: vi.fn(async () => []),
  };
  const container = {
    runBus: bus,
    git: { diff: gitDiff },
    llm: async () => opts.llm,
    intent: { resolveForReview: async () => Promise.reject(new Error('no intent in test')) },
    memory: {
      selectForRun: async () => opts.memory ?? [],
      learnedDismissals: async () => opts.anchors ?? [],
    },
    agentsRepo: { linkedSkills: async () => [] },
    projectContext: { resolveForRun: async () => ({ docs: [], specsRead: [], logLine: null, capLogLine: null }) },
    repoIntel: {},
    config: { promptLogVerbose: false },
  } as unknown as Container;
  const info = vi.fn();
  const logger = { info, warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const executor = new ReviewRunExecutor(container, repo as never, {} as never);
  // The logger is passed per call; keep it on the harness for assertions.
  (executor as unknown as { __logger: typeof logger }).__logger = logger;
  return {
    executor,
    bus,
    llm: opts.llm,
    gitDiff,
    completed,
    traces,
    insertedFindings,
    reviews,
    info,
    published: () =>
      [...completed.keys(), ...traces.keys()]
        .map((id) => bus.buffer(id).map((e) => e.msg).join('\n'))
        .join('\n'),
  };
}

const run = (h: Harness, jobs: { agent: AgentRow; runId: string }[], multi: string | null = 'multi-1') =>
  h.executor.executeRuns('ws', pull as never, repoRow as never, jobs, (h.executor as unknown as { __logger: never }).__logger, 'corr-1', multi);

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('ReviewRunExecutor — multi-agent fan-out', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads the diff once and starts every agent before the first finishes', async () => {
    const llm = new FakeLlm({ m1: { gated: true }, m2: { gated: true }, m3: { gated: true } });
    const h = harness({ llm });
    const jobs = [agent('a1', 'm1'), agent('a2', 'm2'), agent('a3', 'm3')].map((a, i) => ({ agent: a, runId: `run-${i + 1}` }));

    const done = run(h, jobs);
    await vi.waitFor(() => expect(llm.started.sort()).toEqual(['m1', 'm2', 'm3']));
    // contract: all three agents are in flight and none has finished (parallel fan-out)
    expect(llm.finished).toEqual([]);

    ['m1', 'm2', 'm3'].forEach((m) => llm.release(m));
    await done;
    // contract: the diff was loaded exactly once for the whole execution
    expect(h.gitDiff).toHaveBeenCalledTimes(1);
    const loaded = h.info.mock.calls.filter(([, msg]) => msg === 'review: diff loaded');
    expect(loaded).toHaveLength(1);
    expect(loaded[0]![0]).toMatchObject({ multiRunId: 'multi-1', agents: 3 });
    expect([...h.completed.values()].map((c) => c.status)).toEqual(['done', 'done', 'done']);
  });

  it('one failing agent leaves the others done with their reviews stored', async () => {
    const ok = review([finding()]);
    const llm = new FakeLlm({ m1: { review: ok }, m2: { fail: `boom ${KEY}` }, m3: { review: ok } });
    const h = harness({ llm });
    const jobs = [agent('a1', 'm1'), agent('a2', 'm2'), agent('a3', 'm3')].map((a, i) => ({ agent: a, runId: `run-${i + 1}` }));

    await run(h, jobs);
    // contract: the failure is isolated: others done with findings stored, the failed one marked failed
    expect(h.completed.get('run-1')).toMatchObject({ status: 'done', findingsCount: 1 });
    expect(h.completed.get('run-3')).toMatchObject({ status: 'done', findingsCount: 1 });
    expect(h.completed.get('run-2')).toMatchObject({ status: 'failed' });
    expect(h.insertedFindings.size).toBe(2);
    // contract: the stored error message holds no planted secret
    expect(h.completed.get('run-2')!.error).not.toContain(KEY);
    // contract: every run, failed or not, is completed on the bus
    for (const id of ['run-1', 'run-2', 'run-3']) expect(h.bus.isComplete(id)).toBe(true);
  });

  it('fails every agent run of a multi-run when the PR has no changed files', async () => {
    const llm = new FakeLlm({});
    const h = harness({ llm, rawDiff: '' });
    await run(h, [{ agent: agent('a1', 'm1'), runId: 'run-1' }, { agent: agent('a2', 'm2'), runId: 'run-2' }]);
    // contract: an empty diff is a failure, never a clean "approve"
    expect([...h.completed.values()].map((c) => c.status)).toEqual(['failed', 'failed']);
    expect(llm.started).toEqual([]);
  });

  it('puts the memory selection in every trace and suppresses learned dismissals', async () => {
    const memory: MemoryPulled[] = [{ id: 'mem-1', scope: 'repo', kind: 'learning', pr: 3, text: 'Prefer env vars' }];
    const llm = new FakeLlm({
      m1: {
        review: review([
          finding({ id: 'dup', title: 'Hardcoded token in config' }),
          finding({ id: 'keep', category: 'bug', title: 'Redis url unchecked', start_line: 12, end_line: 12 }),
          finding({ id: 'ghost', start_line: 999, end_line: 999 }),
        ]),
      },
      m2: { review: review([]) },
    });
    const h = harness({
      llm,
      memory,
      anchors: [{ memory_id: 'mem-9', file: 'src/config.ts', start_line: 11, end_line: 11, title: 'Hardcoded token in config', category: 'security', severity: 'CRITICAL' }],
    });
    await run(h, [{ agent: agent('a1', 'm1'), runId: 'run-1' }, { agent: agent('a2', 'm2'), runId: 'run-2' }]);

    const t1 = h.traces.get('run-1')!;
    const t2 = h.traces.get('run-2')!;
    // contract: memory_pulled equals the selection, identical for every agent
    expect(t1.memory_pulled).toEqual(memory);
    expect(t2.memory_pulled).toEqual(memory);
    // contract: the matching finding is not stored and is listed with the memory id
    expect(t1.suppressed).toEqual([
      { title: 'Hardcoded token in config', severity: 'CRITICAL', file: 'src/config.ts', start_line: 11, memory_id: 'mem-9' },
    ]);
    expect(h.completed.get('run-1')!.findingsCount).toBe(1);
    // contract: grounding-dropped finding and per-call usage are traced, prompt tokens per block
    expect(t1.grounding_dropped).toMatchObject([{ file: 'src/config.ts', start_line: 999, reason: expect.any(String) }]);
    expect(t1.calls).toMatchObject([{ label: expect.any(String), tokens_in: 10, tokens_out: 5, cost_usd: 0.001, ms: expect.any(Number) }]);
    expect(t1.prompt_tokens).toMatchObject({ system: expect.any(Number), user: expect.any(Number) });
  });

  it('recomputes the verdict, score and blockers from the findings that remain after suppression', async () => {
    const dismissed = { memory_id: 'mem-9', file: 'src/config.ts', start_line: 11, end_line: 11, title: 'Hardcoded token in config', category: 'security', severity: 'CRITICAL' as const };
    const gated = (id: string) => ({ ...agent(id, 'm1'), ciFailOn: 'critical' }) as unknown as AgentRow;
    // The model reports request_changes for a CRITICAL that a learned dismissal suppresses and a WARNING that stays.
    const mixed = review([
      finding({ id: 'dup' }),
      finding({ id: 'keep', severity: 'WARNING', category: 'bug', title: 'Redis url unchecked', start_line: 12, end_line: 12 }),
    ]);
    const h1 = harness({ llm: new FakeLlm({ m1: { review: mixed } }), anchors: [dismissed] });
    await run(h1, [{ agent: gated('a1'), runId: 'run-1' }]);
    // contract: the blocking CRITICAL was dropped; only a WARNING remains, which does not trip a "critical" gate, so
    // the verdict is "comment" (not the model's "request_changes"), the score drops by one warning and blockers are 0
    expect(h1.reviews.get('run-1')).toEqual({ verdict: 'comment', score: 88 });
    expect(h1.completed.get('run-1')).toMatchObject({ score: 88, blockers: 0 });

    // when every finding is suppressed the review is clean
    const h2 = harness({ llm: new FakeLlm({ m1: { review: review([finding({ id: 'dup' })]) } }), anchors: [dismissed] });
    await run(h2, [{ agent: gated('a1'), runId: 'run-1' }]);
    // contract: nothing left to report: approve, full score, no blockers
    expect(h2.reviews.get('run-1')).toEqual({ verdict: 'approve', score: 100 });
    expect(h2.completed.get('run-1')).toMatchObject({ score: 100, blockers: 0 });

    // a remaining finding that trips the gate keeps the review blocking
    const h3 = harness({
      llm: new FakeLlm({ m1: { review: review([finding({ id: 'dup' }), finding({ id: 'other', title: 'SQL built from input', start_line: 12, end_line: 12 })]) } }),
      anchors: [dismissed],
    });
    await run(h3, [{ agent: gated('a1'), runId: 'run-1' }]);
    // contract: a surviving CRITICAL still blocks: request_changes, one blocker
    expect(h3.reviews.get('run-1')).toMatchObject({ verdict: 'request_changes' });
    expect(h3.completed.get('run-1')).toMatchObject({ blockers: 1 });

    // without any suppression the model's own verdict is stored unchanged
    const h4 = harness({ llm: new FakeLlm({ m1: { review: { ...review([finding({ id: 'other', title: 'SQL built from input', start_line: 12, end_line: 12 })]), verdict: 'approve' } as Review } }) });
    await run(h4, [{ agent: gated('a1'), runId: 'run-1' }]);
    // contract: no suppression, no recomputation: the model's own verdict ("approve") is stored unchanged
    expect(h4.reviews.get('run-1')).toMatchObject({ verdict: 'approve' });
  });

  it('stores no planted secret in the trace or the published events', async () => {
    const llm = new FakeLlm({ m1: { review: review([finding()]) } });
    const h = harness({ llm });
    await run(h, [{ agent: agent('a1', 'm1'), runId: 'run-1' }]);
    const trace = h.traces.get('run-1')!;
    // contract: the planted key sits in the diff sent to the model, yet never in what is stored or streamed
    expect(JSON.stringify(trace)).not.toContain(KEY);
    expect(h.published()).not.toContain(KEY);
    expect(trace.prompt_assembly.user).toContain('[REDACTED:github_token]');
    expect(trace.raw_output).toContain('[REDACTED:');
  });

  it('keeps a run cancelled while its model call is in flight cancelled and stores no review', async () => {
    const llm = new FakeLlm({ m1: { gated: true, review: review([finding()]) }, m2: { review: review([]) } });
    const h = harness({ llm });
    const done = run(h, [{ agent: agent('a1', 'm1'), runId: 'run-1' }, { agent: agent('a2', 'm2'), runId: 'run-2' }]);
    await vi.waitFor(() => expect(llm.started).toContain('m1'));
    await flush();
    h.bus.cancel('run-1');
    llm.release('m1');
    await done;
    // contract: the cancelled agent is cancelled with no findings; the other agent still finishes
    expect(h.completed.get('run-1')).toMatchObject({ status: 'cancelled', findingsCount: 0 });
    expect(h.completed.get('run-2')).toMatchObject({ status: 'done' });
    expect(h.insertedFindings.size).toBe(1);
  });
});
