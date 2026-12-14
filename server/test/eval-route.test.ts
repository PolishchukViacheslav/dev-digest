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

  // Phase 3 (EP-AC34…EP-AC46): single-case runs, manual cases and skill evals.
  const INPUT = { diff: '--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1 @@\n+x', pr: { title: '', description: '' } };
  const MANUAL = { ...BODY, input: INPUT };

  it('the 14 Phase 3 routes are registered and answer 422 on a non-uuid id', async () => {
    const app = await buildApp({ config });
    const bad = [
      { method: 'POST', url: '/findings/nope/eval-case-run', payload: BODY },
      { method: 'POST', url: '/agents/nope/eval-cases', payload: MANUAL },
      { method: 'POST', url: '/agents/nope/eval-case-runs', payload: MANUAL },
      { method: 'POST', url: `/agents/${UUID}/eval-cases/nope/runs` },
      { method: 'GET', url: '/skills/nope/eval-cases' },
      { method: 'POST', url: '/skills/nope/eval-cases', payload: MANUAL },
      { method: 'GET', url: `/skills/${UUID}/eval-cases/nope` },
      { method: 'PATCH', url: `/skills/${UUID}/eval-cases/nope`, payload: { name: 'x' } },
      { method: 'DELETE', url: `/skills/${UUID}/eval-cases/nope` },
      { method: 'POST', url: '/skills/nope/eval-case-runs', payload: MANUAL },
      { method: 'POST', url: `/skills/${UUID}/eval-cases/nope/runs`, payload: {} },
      { method: 'POST', url: '/skills/nope/eval-runs', payload: {} },
      { method: 'GET', url: '/skills/nope/eval-runs' },
      { method: 'GET', url: `/skills/${UUID}/eval-runs/nope` },
    ] as const;
    for (const r of bad) {
      const res = await app.inject(r);
      // every new route exists (not 404) and validates its ids with Zod before any service call
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(422);
      // the error is the shared validation envelope
      expect(res.json().error.code, `${r.method} ${r.url}`).toBe('validation_error');
    }
    await app.close();
  });

  it('validates case-editor bodies with the shared Zod shapes before any service call (EP-AC38)', async () => {
    const app = await buildApp({ config });
    const bodies = [
      { url: `/agents/${UUID}/eval-cases`, payload: { ...MANUAL, name: 'n'.repeat(81) } },
      { url: `/agents/${UUID}/eval-cases`, payload: { ...MANUAL, input: { ...INPUT, diff: '' } } },
      { url: `/agents/${UUID}/eval-case-runs`, payload: { ...MANUAL, input: { ...INPUT, diff: 'x'.repeat(65_537) } } },
      { url: `/skills/${UUID}/eval-case-runs`, payload: { ...MANUAL, agent_id: 'not-a-uuid' } },
      { url: `/findings/${UUID}/eval-case-run`, payload: { name: 'n', expectation: { ...BODY.expectation, end_line: 0 } } },
      { url: `/skills/${UUID}/eval-runs`, payload: { agent_id: 'nope' } },
    ];
    for (const b of bodies) {
      const res = await app.inject({ method: 'POST', ...b });
      // an out-of-contract body is a 422 validation error; nothing reaches the database or a model
      expect(res.statusCode, b.url).toBe(422);
    }
    await app.close();
  });
});
