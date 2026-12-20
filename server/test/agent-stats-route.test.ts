// Covers:
// - Q14: `?days=` accepts only the periods 7 / 30 / 90 (default 30) on both stats routes
// - both routes are registered and reject other periods at the edge (422, no DB needed)
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { PeriodQuery } from '../src/modules/agent-stats/routes.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const AGENT = '00000000-0000-4000-8000-000000000001';

describe('PeriodQuery (Q14)', () => {
  it('accepts 7, 30 and 90 days and defaults to 30', () => {
    // query strings arrive as text and are coerced to the period number
    expect(['7', '30', '90'].map((d) => PeriodQuery.parse({ days: d }).days)).toEqual([7, 30, 90]);
    // no period given means 30 days
    expect(PeriodQuery.parse({}).days).toBe(30);
  });

  it('rejects any other period', () => {
    // 45, 365, 0 and non-numbers are not selectable periods
    for (const days of ['45', '365', '0', 'abc', '7.5']) expect(PeriodQuery.safeParse({ days }).success).toBe(false);
  });
});

describe('agent stats routes (no DB)', () => {
  it('reject a period outside 7 / 30 / 90 before the handler runs (422)', async () => {
    const app = await buildApp({ config });
    try {
      for (const url of [`/agents/${AGENT}/stats?days=45`, '/agent-performance?days=14']) {
        const res = await app.inject({ method: 'GET', url });
        // registered route + edge validation => 422 validation_error, not 404 and not a DB error
        expect({ url, status: res.statusCode, code: res.json().error?.code }).toEqual({
          url,
          status: 422,
          code: 'validation_error',
        });
      }
    } finally {
      await app.close();
    }
  });
});
