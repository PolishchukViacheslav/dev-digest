import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

// No DB: param validation runs before the handler. An unregistered route would answer 404.
describe('/repos/:id/onboarding (no DB)', () => {
  it('both routes are registered and validate the id (422)', async () => {
    const app = await buildApp({ config });
    for (const method of ['GET', 'POST'] as const) {
      const res = await app.inject({ method, url: '/repos/not-a-uuid/onboarding' });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
    await app.close();
  });
});
