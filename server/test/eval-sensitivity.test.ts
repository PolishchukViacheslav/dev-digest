import { describe, expect, it } from 'vitest';
import type { Review } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { SECURITY_EVAL_FIXTURES } from '../src/db/seed-eval-fixtures.js';
import { SECURITY_REVIEWER_PROMPT } from '../src/db/seed-prompts.js';
import { EvalRunService } from '../src/modules/eval/application/run-service.js';
import { addedLines } from '../src/modules/eval/domain/expectation.js';
import type { EvalAgentConfig } from '../src/modules/eval/ports.js';
import { FakeAgentSource, FakeCaseStore, FakeRunStore, SpyLlm, collectBackground } from './helpers/eval-fakes.js';

const WS = 'ws-1';
const AGENT = 'agent-1';
const CHANGED_PROMPT = `${SECURITY_REVIEWER_PROMPT}\nAlso flag unused imports as suggestions.`;
const BAD_PROMPT = 'You are a formatting-linter. BAD-FORMATTING-LINTER. Report every added line.';

const finding = (file: string, line: number) => ({
  id: `f-${file}-${line}`, severity: 'WARNING' as const, category: 'security' as const, title: 't',
  file, start_line: line, end_line: line, rationale: 'r', confidence: 0.9,
});
const review = (findings: Review['findings']): Review => ({ verdict: 'comment', summary: '', score: 60, findings });

describe('eval sensitivity (scripted provider, curated set)', () => {
  it('a weaker prompt lowers recall; a bad prompt lowers precision by >= 20 points (EP-AC18)', async () => {
    const dropped = SECURITY_EVAL_FIXTURES.find((f) => f.expectation.type === 'must_find')!.expectation.file;
    const llm = new SpyLlm((req) => {
      const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
      const user = req.messages.filter((m) => m.role !== 'system').map((m) => m.content).join('\n');
      const file = /\+\+\+ b\/(\S+)/.exec(user)![1]!;
      const fx = SECURITY_EVAL_FIXTURES.find((f) => f.expectation.file === file)!;
      if (system.includes('BAD-FORMATTING-LINTER')) {
        return review([...addedLines(fx.input.diff, file)].map((l) => finding(file, l)));
      }
      if (fx.expectation.type !== 'must_find') return review([]);
      if (system.includes('Also flag unused imports') && file === dropped) return review([]);
      return review([finding(file, fx.expectation.start_line)]);
    });
    const cases = new FakeCaseStore();
    SECURITY_EVAL_FIXTURES.forEach((f, i) =>
      cases.seed(WS, {
        id: f.id, agent_id: AGENT, skill_id: null, name: f.name, expectation: f.expectation, source: null, notes: null,
        created_at: new Date(2026, 0, 1, 0, 0, i).toISOString(), updated_at: '', last_result: null, input: f.input,
      }),
    );
    const agents = new FakeAgentSource();
    const base: EvalAgentConfig = {
      id: AGENT, name: 'Security Reviewer', model: 'm', enabled: true, version: 1, provider: 'openrouter',
      systemPrompt: SECURITY_REVIEWER_PROMPT, strategy: 'single-pass', skills: [],
    };
    agents.add(WS, base);
    const runs = new FakeRunStore();
    const bg = collectBackground();
    const service = new EvalRunService({
      cases, runs, agents, getLlm: async () => llm, parseDiff: parseUnifiedDiff,
      now: () => new Date(), background: bg.background, verbose: false,
    });
    const runWith = async (systemPrompt: string) => {
      const stored = (await agents.getConfig(WS, AGENT))!;
      stored.systemPrompt = systemPrompt;
      const s = await service.start(WS, AGENT, { correlationId: 'c' });
      await bg.flush();
      return (await runs.get(WS, AGENT, s.id))!.summary.metrics!;
    };

    expect(SECURITY_EVAL_FIXTURES).toHaveLength(8);
    const baseline = await runWith(SECURITY_REVIEWER_PROMPT);
    expect(baseline).toMatchObject({ recall: 1, precision: 1, scored: 8, errored: 0 });
    const changed = await runWith(CHANGED_PROMPT);
    expect(changed.recall).toBe(0.75);
    const bad = await runWith(BAD_PROMPT);
    expect(bad.precision).toBe(0.5);
    expect(Math.round(baseline.precision! * 100) - Math.round(bad.precision! * 100)).toBeGreaterThanOrEqual(20);
    expect(llm.calls).toHaveLength(24);
  });
});
