// Covers:
// - promptTokens sums estimated tokens per stored prompt block (MAR-AC22)
// - traceCalls lists one entry per model call with tokens, cost and ms; unknown cost stays null
// - traceGroundingDropped maps each dropped finding with its reason
// - redactAssembly removes planted secrets from every stored prompt block (MAR-AC24)
// - memoryLine renders `[kind · scope] text`
import { describe, it, expect } from 'vitest';
import type { PromptAssembly } from '@devdigest/shared';
import {
  memoryLine,
  promptTokens,
  redactAssembly,
  traceCalls,
  traceGroundingDropped,
} from '../src/modules/reviews/domain/trace-extras.js';

const KEY = 'gh' + 'p_' + 'abcdefghijklmnopqrstuvwxyz0123456789';

describe('trace extras', () => {
  it('maps sections to prompt blocks and sums them', () => {
    const out = promptTokens([
      { section: 'system', estTokens: 10 },
      { section: 'injection_guard', estTokens: 5 },
      { section: 'diff', estTokens: 100 },
      { section: 'task', estTokens: 3 },
      { section: 'memory', estTokens: 7 },
    ]);
    // contract: guard rides in the system block; task and diff are the user block; absent blocks are absent
    expect(out).toEqual({ system: 15, user: 103, memory: 7 });
  });

  it('lists one trace call per model call and keeps unknown cost null', () => {
    const calls = traceCalls([
      { label: 'chunk 1', tokensIn: 100, tokensOut: 20, costUsd: 0.01, ms: 120 },
      { label: 'chunk 2', tokensIn: 50, tokensOut: 5, costUsd: null, ms: 80 },
    ]);
    // contract: one entry per call, unknown price is null (never 0)
    expect(calls).toEqual([
      { label: 'chunk 1', tokens_in: 100, tokens_out: 20, cost_usd: 0.01, ms: 120 },
      { label: 'chunk 2', tokens_in: 50, tokens_out: 5, cost_usd: null, ms: 80 },
    ]);
  });

  it('trace from a fake outcome with 2 calls and 1 dropped finding', () => {
    const calls = traceCalls([
      { label: 'a', tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1 },
      { label: 'b', tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1 },
    ]);
    const dropped = traceGroundingDropped([
      { finding: { title: 'Phantom', file: 'src/x.ts', start_line: 999, end_line: 999 }, reason: 'line not in diff' },
    ]);
    // contract: two calls and exactly one dropped finding with its reason
    expect(calls).toHaveLength(2);
    expect(dropped).toEqual([
      { title: 'Phantom', file: 'src/x.ts', start_line: 999, end_line: 999, reason: 'line not in diff' },
    ]);
  });

  it('redacts a planted key from every stored prompt block but keeps absent blocks absent', () => {
    const assembly: PromptAssembly = {
      system: `sys ${KEY}`,
      skills: `skill ${KEY}`,
      memory: `mem ${KEY}`,
      specs: null,
      user: `diff +token ${KEY}`,
    };
    const out = redactAssembly(assembly);
    // contract: the stored trace holds no planted key
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(out.system).toContain('[REDACTED:github_token]');
    expect(out.specs).toBeNull();
    // contract: the input (what is sent to the model) is untouched
    expect(assembly.system).toContain(KEY);
  });

  it('renders a memory line with kind and scope', () => {
    // contract: `[kind · scope] text`
    expect(memoryLine({ id: 'm', kind: 'learning', scope: 'repo', pr: 1, text: 'Use zod' })).toBe(
      '[learning · repo] Use zod',
    );
  });
});
