import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const UUID = '00000000-0000-4000-8000-000000000001';
const BODY = {
  name: 'n',
  expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null },
};

// No DB: Zod params run before the handler. An unregistered route would answer 404.
describe('eval routes (no DB)', () => {
  it('all 11 eval routes are registered and answer 422 on a non-uuid id', async () => {
    const app = await buildApp({ config });
    const bad = [
      { method: 'GET', url: '/findings/nope/eval-case-preview' },
      { method: 'POST', url: '/findings/nope/eval-case', payload: BODY },
      { method: 'GET', url: '/agents/nope/eval-cases' },
      { method: 'GET', url: `/agents/${UUID}/eval-cases/nope` },
      { method: 'PATCH', url: `/agents/${UUID}/eval-cases/nope`, payload: { name: 'x' } },
      { method: 'DELETE', url: `/agents/${UUID}/eval-cases/nope` },
      { method: 'POST', url: '/agents/nope/eval-runs' },
      { method: 'GET', url: '/agents/nope/eval-runs' },
      { method: 'GET', url: `/agents/${UUID}/eval-runs/compare?base=nope&head=${UUID}` },
      { method: 'GET', url: `/agents/${UUID}/eval-runs/nope` },
    ] as const;
    for (const r of bad) {
      const res = await app.inject(r);
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
    // The eleventh (GET /eval/dashboard) has no id; it must at least be registered (not 404).
    const dash = await app.inject({ method: 'GET', url: '/eval/dashboard' });
    expect(dash.statusCode).not.toBe(404);
    await app.close();
  });
});
