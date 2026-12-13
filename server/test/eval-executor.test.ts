import { describe, expect, it } from 'vitest';
import type { Review } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { classifyCaseError, runCase } from '../src/modules/eval/application/executor.js';
import { EVAL_TASK_LINE } from '../src/modules/eval/constants.js';
import type { EvalAgentConfig, SnapshotCase } from '../src/modules/eval/ports.js';
import { ExternalServiceError } from '../src/platform/errors.js';
import { SpyLlm } from './helpers/eval-fakes.js';

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/src/a.ts',
  '@@ -0,0 +1,3 @@',
  '+const a = 1;',
  '+const b = 2;',
  '+const c = 3;',
  '',
].join('\n');

const config = (over: Partial<EvalAgentConfig> = {}): EvalAgentConfig => ({
  id: 'agent-1',
  name: 'Agent',
  model: 'test-model',
  enabled: true,
  version: 3,
  provider: 'openrouter',
  systemPrompt: 'SYSTEM-PROMPT-MARKER',
  strategy: 'single-pass',
  skills: [
    { id: 's1', name: 'Skill One', version: 2, type: 'rule', body: '  SKILL-BODY-ONE  ' },
  ],
  ...over,
});

const snapshotCase = (): SnapshotCase => ({
  id: 'case-1',
  name: 'NAME-SENTINEL',
  expectation: {
    type: 'must_find',
    file: 'src/a.ts',
    start_line: 1,
    end_line: 2,
    severity: null,
    category: null,
    title: 'EXPECTATION-SENTINEL',
  },
  input: {
    diff: DIFF,
    files: ['src/a.ts'],
    pr: { title: 'PR-TITLE-MARKER', description: 'PR-BODY-MARKER' },
  },
});

const review = (lines: [number, number][]): Review => ({
  verdict: 'comment',
  summary: 's',
  score: 80,
  findings: lines.map(([s, e], i) => ({
    id: `f${i}`,
    severity: 'WARNING',
    category: 'bug',
    title: 'finding',
    file: 'src/a.ts',
    start_line: s,
    end_line: e,
    rationale: 'r',
    confidence: 0.9,
  })),
});

const deps = { parseDiff: parseUnifiedDiff, verbose: false };
const ctx = { runId: 'run-1', correlationId: 'corr-1' };

describe('eval executor', () => {
  it('sends only the snapshotted prompt, enabled skills, frozen diff and PR text (EP-AC10)', async () => {
    const llm = new SpyLlm(() => review([[1, 1]]));
    const out = await runCase(snapshotCase(), config(), llm, deps, ctx);
    expect(out.result.status).toBe('passed');
    expect(llm.calls).toHaveLength(1);
    const messages = llm.messages[0]!;
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const user = messages.filter((m) => m.role !== 'system').map((m) => m.content).join('\n');
    const all = `${system}\n${user}`;
    expect(system).toContain('SYSTEM-PROMPT-MARKER');
    expect(user).toContain('### Skill: Skill One (rule)\nSKILL-BODY-ONE');
    expect(user).toContain('+const a = 1;');
    for (const absent of ['NAME-SENTINEL', 'EXPECTATION-SENTINEL', 'notes']) {
      expect(all).not.toContain(absent);
    }
    for (const section of [
      '## Repo skeleton',
      '## Callers of changed symbols',
      '## Project context',
      '## Relevant memory',
      '## PR intent & scope',
    ]) {
      expect(all).not.toContain(section);
    }
  });

  it('puts PR title and description inside the untrusted pr-description block, never in the task line', async () => {
    const llm = new SpyLlm(() => review([]));
    await runCase(snapshotCase(), config({ skills: [] }), llm, deps, ctx);
    const user = llm.messages[0]!.filter((m) => m.role !== 'system').map((m) => m.content).join('\n');
    const taskIdx = user.indexOf(EVAL_TASK_LINE);
    expect(taskIdx).toBeGreaterThanOrEqual(0);
    const taskLine = user.split('\n').find((l) => l.includes(EVAL_TASK_LINE))!;
    expect(taskLine).toBe(EVAL_TASK_LINE);
    expect(taskLine).not.toContain('PR-TITLE-MARKER');
    const block = user.slice(user.indexOf('## PR description'));
    expect(block).toContain('Title: PR-TITLE-MARKER');
    expect(block).toContain('PR-BODY-MARKER');
    expect(user.indexOf('PR-TITLE-MARKER')).toBeGreaterThan(user.indexOf('## PR description'));
    expect(user).not.toContain('## Skills / rules');
  });

  it('maps errors to invalid_output, timeout and provider_error', async () => {
    const run = (respond: () => Review | Error | Promise<Review | Error>, timeoutMs?: number) =>
      runCase(snapshotCase(), config(), new SpyLlm(respond), { ...deps, ...(timeoutMs ? { timeoutMs } : {}) }, ctx);

    const provider = await run(() => new Error('connection reset'));
    expect(provider.result).toMatchObject({ status: 'errored', error: 'provider_error', findings: [] });
    expect(provider.counts).toMatchObject({ status: 'errored', kept: 0, dropped: 0 });

    expect((await run(() => new Error('Structured output failed schema validation'))).result.error).toBe(
      'invalid_output',
    );
    expect(
      (await run(() => new ExternalServiceError('bad json', { raw: '{oops' }))).result.error,
    ).toBe('invalid_output');

    const timeout = await run(() => new Promise<Review>(() => undefined), 20);
    expect(timeout.result).toMatchObject({ status: 'errored', error: 'timeout' });
  });

  it('classifies a ZodError from another zod instance by shape', () => {
    const foreign = Object.assign(new Error('x'), { name: 'ZodError', issues: [] });
    expect(classifyCaseError(foreign)).toBe('invalid_output');
    expect(classifyCaseError(new Error('boom'))).toBe('provider_error');
  });

  it('keeps unknown cost as null and reports uncapped counts', async () => {
    const llm = new SpyLlm(() => review([[1, 1], [3, 3], [9, 9]]), { costUsd: null });
    const out = await runCase(snapshotCase(), config(), llm, deps, ctx);
    expect(out.result.cost_usd).toBeNull();
    expect(out.counts).toMatchObject({ matched: 1, kept: 2, dropped: 1 });
    expect(out.result.dropped).toHaveLength(1);
  });
});
