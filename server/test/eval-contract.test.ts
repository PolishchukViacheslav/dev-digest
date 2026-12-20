import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  EvalExpectation,
  EvalCaseCreate,
  EvalRunDetail,
  EvalRunSummary,
  type EvalCaseResult,
} from '@devdigest/shared';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HEX64 = 'a'.repeat(64);

const expectation = {
  type: 'must_find' as const,
  file: 'src/a.ts',
  start_line: 3,
  end_line: 5,
  severity: 'CRITICAL' as const,
  category: 'security' as const,
  title: 'SQL injection',
};

const summary = {
  id: 'run-1',
  agent_id: 'agent-1',
  agent_name: 'Security Reviewer',
  status: 'completed' as const,
  error: null,
  started_at: '2026-12-13T10:00:00.000Z',
  finished_at: '2026-12-13T10:01:00.000Z',
  progress: { done: 50, total: 50 },
  agent_version: 1,
  provider: 'openrouter' as const,
  model: 'm',
  dataset: { version: HEX64, short: 'aaaaaaaa', cases: 50 },
  metrics: null,
  cost_usd: null,
  tokens_in: 0,
  tokens_out: 0,
  duration_ms: 60000,
};

describe('eval contracts', () => {
  it('server and client copies of contracts/eval.ts, eval-ci.ts, knowledge.ts and index.ts are byte-identical (EP-AC19)', () => {
    for (const f of ['contracts/eval.ts', 'contracts/eval-ci.ts', 'contracts/knowledge.ts', 'index.ts']) {
      const server = readFileSync(resolve(root, 'server/src/vendor/shared', f), 'utf8');
      const client = readFileSync(resolve(root, 'client/src/vendor/shared', f), 'utf8');
      expect(client, f).toBe(server);
    }
  });

  it('EvalExpectation rejects end_line < start_line, start_line 0, a 501-char file and a 201-char title, naming the field', () => {
    expect(EvalExpectation.safeParse(expectation).success).toBe(true);
    const paths = (v: unknown): string[] => {
      const r = EvalExpectation.safeParse(v);
      return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    };
    expect(paths({ ...expectation, start_line: 9, end_line: 4 })).toContain('end_line');
    expect(paths({ ...expectation, start_line: 0 })).toContain('start_line');
    expect(paths({ ...expectation, file: 'f'.repeat(501) })).toContain('file');
    expect(paths({ ...expectation, title: 't'.repeat(201) })).toContain('title');
  });

  it('EvalCaseCreate accepts name 1..80 and notes ≤ 2 000 and rejects 81 / 2 001', () => {
    expect(EvalCaseCreate.safeParse({ name: 'n', expectation, notes: 'x'.repeat(2000) }).success).toBe(true);
    expect(EvalCaseCreate.safeParse({ name: 'n'.repeat(80), expectation }).success).toBe(true);
    expect(EvalCaseCreate.safeParse({ name: '', expectation }).success).toBe(false);
    expect(EvalCaseCreate.safeParse({ name: 'n'.repeat(81), expectation }).success).toBe(false);
    expect(EvalCaseCreate.safeParse({ name: 'n', expectation, notes: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('a maximal EvalRunDetail (50 cases × 50 kept + 50 dropped findings) parses and serializes under 512 KB', () => {
    const result = (i: number): EvalCaseResult => ({
      case_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      case_name: `case-${i}`,
      expectation,
      status: 'passed',
      error: null,
      findings: Array.from({ length: 50 }, (_, k) => ({
        file: 'a.ts',
        start_line: k + 1,
        end_line: k + 2,
        severity: 'WARNING' as const,
        category: 'bug' as const,
        title: 'Null dereference',
        matches: k === 0,
      })),
      dropped: Array.from({ length: 50 }, (_, k) => ({
        file: 'a.ts',
        start_line: k + 1,
        end_line: k + 2,
        reason: 'not in diff',
      })),
      tokens_in: 1000,
      tokens_out: 500,
      cost_usd: 0.01,
      duration_ms: 1000,
    });
    const detail = {
      ...summary,
      config: {
        agent_version: 1,
        provider: 'openrouter' as const,
        model: 'm',
        system_prompt: 's'.repeat(2000),
        strategy: 'single-pass' as const,
        skills: [{ id: 'sk', name: 'skill', version: 1 }],
      },
      results: Array.from({ length: 50 }, (_, i) => result(i)),
    };
    const parsed = EvalRunDetail.parse(detail);
    expect(Buffer.byteLength(JSON.stringify(parsed))).toBeLessThan(512 * 1024);
    expect(EvalRunDetail.safeParse({ ...detail, results: [{ ...result(0), findings: result(0).findings.concat(result(0).findings[0]!) }] }).success).toBe(false);
  });

  it('EvalRunSummary requires a 64-hex dataset version and an 8-hex short version', () => {
    expect(EvalRunSummary.safeParse(summary).success).toBe(true);
    expect(EvalRunSummary.safeParse({ ...summary, dataset: { ...summary.dataset, version: 'a'.repeat(63) } }).success).toBe(false);
    expect(EvalRunSummary.safeParse({ ...summary, dataset: { ...summary.dataset, version: 'G'.repeat(64) } }).success).toBe(false);
    expect(EvalRunSummary.safeParse({ ...summary, dataset: { ...summary.dataset, short: 'aaaaaaa' } }).success).toBe(false);
  });
});
