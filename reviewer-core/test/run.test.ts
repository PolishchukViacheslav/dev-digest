// Covers:
// - reviewPullRequest reports one calls[] entry per model call, with per-call tokens, cost and duration
// - map-reduce labels calls by file path; single-pass records exactly one call
// - outcome token/cost totals equal the sum of calls[]; an unknown call cost makes the total unknown (null)
// - sections describes the same prompt assembly as `assembly` (memory section present only with memory)
// - grounding "{kept}/{total} passed" is paired with every dropped finding and its reason
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { LLMProvider, StructuredResult } from '@devdigest/shared';
import { MockLLMProvider, MockGitClient } from '../../server/src/adapters/mocks.js';
import { reviewPullRequest } from '../src/index.js';

/**
 * Engine-level test for reviewPullRequest (the core lifted out of the server's
 * runOneAgent). Uses the server's mock LLM + git so we exercise the real
 * assemble → completeStructured → reduce → grounding pipeline with no DB/SSE.
 */
describe('reviewPullRequest (engine)', () => {
  // One grounded finding (line 11 is in the MockGitClient diff) + one
  // hallucinated finding (line 999) the grounding gate must drop.
  const fixture = {
    verdict: 'request_changes',
    summary: 'secret key committed',
    score: 38,
    findings: [
      {
        id: 'f1',
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key',
        file: 'src/config.ts',
        start_line: 11,
        end_line: 11,
        rationale: 'sk_live in diff',
        confidence: 0.98,
        kind: 'finding',
      },
      {
        id: 'f-hallucinated',
        severity: 'WARNING',
        category: 'bug',
        title: 'phantom finding on a line not in the diff',
        file: 'src/config.ts',
        start_line: 999,
        end_line: 999,
        rationale: 'not real',
        confidence: 0.3,
        kind: 'finding',
      },
    ],
  };

  it('single-pass: assembles, grounds, drops the hallucinated finding', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();

    const events: string[] = [];
    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'gpt-4.1',
      diff,
      llm,
      task: 'Review PR #482',
      onEvent: (e) => events.push(e.msg),
    });

    expect(outcome.mode).toBe('single-pass');
    expect(outcome.grounding).toBe('1/2 passed');
    expect(outcome.review.findings).toHaveLength(1);
    expect(outcome.review.findings[0]!.start_line).toBe(11);
    expect(outcome.dropped).toHaveLength(1);
    // Score is derived from the SURVIVING findings, not the model's self-reported
    // 38: one CRITICAL remains after grounding ⇒ 100 − 35 = 65.
    expect(outcome.review.score).toBe(65);
    // progress is surfaced (server bridges this onto SSE; runner logs it)
    expect(events.some((m) => m.includes('Citation grounding'))).toBe(true);
  });

  it('score is deterministic from findings: a clean approve scores 100', async () => {
    // Model "approves" but reports a nonsense low score (the cheap-model bug).
    // The engine must ignore that and score the zero findings as a perfect 100.
    const clean = { verdict: 'approve', summary: 'looks good', score: 10, findings: [] };
    const llm = new MockLLMProvider('openai', { structured: clean });
    const diff = await new MockGitClient().diff();

    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'deepseek/deepseek-v4-flash',
      diff,
      llm,
      task: 'Review PR #5',
    });

    expect(outcome.review.findings).toHaveLength(0);
    expect(outcome.review.score).toBe(100);
  });

  it('checkCancelled throwing aborts before the LLM call', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();
    await expect(
      reviewPullRequest({
        systemPrompt: 's',
        model: 'gpt-4.1',
        diff,
        llm,
        checkCancelled: () => {
          throw new Error('cancelled');
        },
      }),
    ).rejects.toThrow('cancelled');
  });

  it('forwards sessionId to every LLM call (OpenRouter session grouping)', async () => {
    const seen: (string | undefined)[] = [];
    const recorder: LLMProvider = {
      id: 'openrouter',
      async completeStructured<T>(req): Promise<StructuredResult<T>> {
        seen.push(req.sessionId);
        return {
          data: fixture as unknown as T,
          model: req.model,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          raw: '',
          attempts: 1,
        };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
    const diff = await new MockGitClient().diff();
    await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm: recorder, sessionId: 'sess-abc' });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s === 'sess-abc')).toBe(true);
  });
});

describe('reviewPullRequest — per-call usage tracking (MAR-AC22)', () => {
  const FILES = ['src/a.ts', 'src/b.ts'];
  const rawDiff = FILES.map(
    (f) =>
      `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  key: "x",\n   other: y,`,
  ).join('\n');

  const finding = (id: string, file: string, line: number) => ({
    id,
    severity: 'WARNING',
    category: 'bug',
    title: `finding ${id}`,
    file,
    start_line: line,
    end_line: line,
    rationale: 'r',
    confidence: 0.9,
    kind: 'finding',
  });

  // Deterministic provider: usage per call is fixed; the finding returned depends on
  // which file's diff slice the prompt carries. a.ts also yields one phantom line.
  type FakeUsage = {
    tokensIn: number;
    tokensOut: number;
    costUsd: number | null;
    costSource?: 'provider' | 'estimate' | null;
  };
  function fakeLlm(usage: FakeUsage[]): LLMProvider {
    let i = 0;
    return {
      id: 'openrouter',
      async completeStructured<T>(req): Promise<StructuredResult<T>> {
        const u = usage[i++]!;
        const user = req.messages[1]!.content;
        const findings = [] as unknown[];
        if (user.includes('a/src/a.ts')) {
          findings.push(finding('a1', 'src/a.ts', 11), finding('a-phantom', 'src/a.ts', 999));
        }
        if (user.includes('a/src/b.ts')) findings.push(finding('b1', 'src/b.ts', 11));
        const data = { verdict: 'comment', summary: 's', score: 50, findings };
        const costSource = u.costSource !== undefined ? u.costSource : u.costUsd === null ? null : 'provider';
        return { data: data as unknown as T, model: req.model, ...u, costSource, raw: 'raw', attempts: 1 };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('map-reduce records one call per file; totals are their sum; sections and grounding are reported', async () => {
    const diff = await new MockGitClient({ diff: rawDiff }).diff();
    const outcome = await reviewPullRequest({
      systemPrompt: 'sys',
      model: 'm',
      diff,
      llm: fakeLlm([
        { tokensIn: 100, tokensOut: 10, costUsd: 0.5 },
        { tokensIn: 200, tokensOut: 20, costUsd: 0.25 },
      ]),
      strategy: 'map-reduce',
      memory: ['prefer early returns'],
    });

    // one model call per file, labelled by path, each with tokens in/out, cost and duration
    expect(outcome.mode).toBe('map-reduce');
    expect(outcome.calls).toHaveLength(2);
    expect(outcome.calls.map((c) => c.label)).toEqual(FILES);
    expect(outcome.calls[0]).toMatchObject({ tokensIn: 100, tokensOut: 10, costUsd: 0.5, ms: expect.any(Number) });
    expect(outcome.calls[1]).toMatchObject({ tokensIn: 200, tokensOut: 20, costUsd: 0.25, ms: expect.any(Number) });

    // run totals equal the sum of the per-call usage
    expect(outcome.tokensIn).toBe(300);
    expect(outcome.tokensOut).toBe(30);
    expect(outcome.costUsd).toBe(0.75);

    // prompt section stats are reported for the trace, including the memory block
    expect(outcome.sections.length).toBeGreaterThan(0);
    expect(outcome.sections.find((s) => s.section === 'memory')).toMatchObject({
      trusted: false,
      estTokens: expect.any(Number),
    });
    expect(outcome.sections.find((s) => s.section === 'diff')).toBeDefined();
    expect(outcome.assembly.memory).toContain('prefer early returns');

    // grounding gate: "{kept}/{total} passed" with every dropped finding and a reason
    expect(outcome.grounding).toBe('2/3 passed');
    expect(outcome.dropped).toHaveLength(1);
    expect(outcome.dropped[0]).toMatchObject({
      finding: { id: 'a-phantom' },
      reason: expect.any(String),
    });
  });

  it('single-pass records exactly one call labelled "all files"', async () => {
    const diff = await new MockGitClient({ diff: rawDiff }).diff();
    const outcome = await reviewPullRequest({
      systemPrompt: 'sys',
      model: 'm',
      diff,
      llm: fakeLlm([{ tokensIn: 7, tokensOut: 3, costUsd: 0.01 }]),
      strategy: 'single-pass',
    });

    expect(outcome.calls).toHaveLength(1);
    expect(outcome.calls[0]).toMatchObject({ label: 'all files', tokensIn: 7, tokensOut: 3, costUsd: 0.01 });
    // without memory there is no memory section
    expect(outcome.sections.some((s) => s.section === 'memory')).toBe(false);
  });

  it('an unknown call cost stays null per call and makes the total null (never coerced to 0)', async () => {
    const diff = await new MockGitClient({ diff: rawDiff }).diff();
    const outcome = await reviewPullRequest({
      systemPrompt: 'sys',
      model: 'm',
      diff,
      llm: fakeLlm([
        { tokensIn: 1, tokensOut: 1, costUsd: 0.5 },
        { tokensIn: 1, tokensOut: 1, costUsd: null },
      ]),
      strategy: 'map-reduce',
    });

    expect(outcome.calls[0]!.costUsd).toBe(0.5);
    expect(outcome.calls[1]!.costUsd).toBeNull();
    expect(outcome.costUsd).toBeNull();
  });

  it('run cost source: provider only when every call is provider, null when the cost is unknown', async () => {
    const diff = await new MockGitClient({ diff: rawDiff }).diff();
    const run = (usage: FakeUsage[]) =>
      reviewPullRequest({ systemPrompt: 'sys', model: 'm', diff, llm: fakeLlm(usage), strategy: 'map-reduce' });

    // every call reported the charge -> provider, and each call carries its own source
    const allProvider = await run([
      { tokensIn: 1, tokensOut: 1, costUsd: 0.5, costSource: 'provider' },
      { tokensIn: 1, tokensOut: 1, costUsd: 0.25, costSource: 'provider' },
    ]);
    expect(allProvider.calls.map((c) => c.costSource)).toEqual(['provider', 'provider']);
    expect(allProvider.costSource).toBe('provider');

    // one call from the price book -> the run is an estimate
    const mixed = await run([
      { tokensIn: 1, tokensOut: 1, costUsd: 0.5, costSource: 'provider' },
      { tokensIn: 1, tokensOut: 1, costUsd: 0.25, costSource: 'estimate' },
    ]);
    expect(mixed.costUsd).toBe(0.75);
    expect(mixed.costSource).toBe('estimate');

    // one unknown call -> unknown cost and no source
    const unknown = await run([
      { tokensIn: 1, tokensOut: 1, costUsd: 0.5, costSource: 'provider' },
      { tokensIn: 1, tokensOut: 1, costUsd: null, costSource: null },
    ]);
    expect(unknown.costUsd).toBeNull();
    expect(unknown.costSource).toBeNull();
  });
});
