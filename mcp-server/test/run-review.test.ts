import { describe, expect, it, vi } from 'vitest';
import { runReviewAndWait } from '../src/core/run-review.js';
import { run } from './fixtures.js';
import { fakeApi } from './helpers.js';

const PULL = { id: 'pr-3', number: 3 };
const detail = (files: number) => ({ id: 'pr-3', number: 3, title: 't', status: 'closed', head_sha: 's', files: Array.from({ length: files }, (_, i) => ({ path: `f${i}.ts` })) });

describe('runReviewAndWait', () => {
  it('refreshes the PR, starts the run and polls until it finishes', async () => {
    const statuses = ['running', 'running', 'done'];
    const api = fakeApi({
      getPull: vi.fn(async () => detail(2)),
      startReview: vi.fn(async () => ({ runs: [{ run_id: 'run-1', agent_id: 'a-sec', agent_name: 'S' }] })),
      listRuns: vi.fn(async () => [run({ status: statuses.shift() ?? 'done' })]),
    });
    const out = await runReviewAndWait(api, PULL, 'a-sec', { timeoutMs: 10_000, pollMs: 1, sleep: async () => {} });
    expect(out).toMatchObject({ runId: 'run-1', timedOut: false, run: { status: 'done' } });
    const order = (fn: unknown) => (fn as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0] ?? Infinity;
    expect(order(api.getPull)).toBeLessThan(order(api.startReview));
    expect(api.listRuns).toHaveBeenCalledTimes(3);
  });

  it('refuses a PR with no files instead of reviewing an empty diff', async () => {
    const api = fakeApi({ getPull: async () => detail(0), startReview: vi.fn() });
    await expect(runReviewAndWait(api, PULL, 'a-sec', { timeoutMs: 1, pollMs: 1 })).rejects.toThrow(/no changed files/);
    expect(api.startReview).not.toHaveBeenCalled();
  });

  it('gives up waiting at the deadline and reports the run as still running', async () => {
    let t = 0;
    const api = fakeApi({
      getPull: async () => detail(1),
      startReview: async () => ({ runs: [{ run_id: 'run-1', agent_id: 'a-sec', agent_name: 'S' }] }),
      listRuns: async () => [run({ status: 'running' })],
    });
    const out = await runReviewAndWait(api, PULL, 'a-sec', { timeoutMs: 100, pollMs: 50, now: () => t, sleep: async (ms) => void (t += ms) });
    expect(out.timedOut).toBe(true);
    expect(out.run?.status).toBe('running');
  });
});
