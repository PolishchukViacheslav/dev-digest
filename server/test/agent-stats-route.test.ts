// Covers:
// - APD-AC5: both routes are registered and answer 400 invalid_window with details.param for a bad window,
//   before any database access (no DB in this test)
// - the query schema lets strings and repeated strings through: the window rules are not a Zod refinement
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { WindowQuery } from '../src/modules/agent-stats/routes.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const AGENT = '00000000-0000-4000-8000-000000000001';

describe('WindowQuery', () => {
  it('passes strings and repeated strings and defaults nothing (the parser owns the rules)', () => {
    // no parameter parses to an empty query; a repeated parameter arrives as an array
    expect(WindowQuery.parse({})).toEqual({});
    expect(WindowQuery.parse({ days: '14', from: ['a', 'b'] })).toEqual({ days: '14', from: ['a', 'b'] });
  });
});

describe('agent stats routes (no DB)', () => {
  it('both routes answer 400 invalid_window with details.param before touching the DB', async () => {
    const app = await buildApp({ config });
    try {
      const cases: Array<[string, string]> = [
        ['days=14', 'days'],
        ['days=7&from=2026-12-01&to=2026-12-02', 'days'],
        ['from=2026-12-01', 'to'],
        ['from=2026-12-10&to=2026-12-01', 'from'],
        ['from=2999-01-01&to=2999-01-02', 'to'],
        ['days=7&days=30', 'days'],
      ];
      for (const base of [`/agents/${AGENT}/stats`, '/agent-performance']) {
        for (const [qs, param] of cases) {
          const res = await app.inject({ method: 'GET', url: `${base}?${qs}` });
          // registered route + window parser => 400 with the offending parameter, not 404, 422 or a DB error
          expect({ url: `${base}?${qs}`, status: res.statusCode, code: res.json().error?.code, param: res.json().error?.details?.param }).toEqual({
            url: `${base}?${qs}`,
            status: 400,
            code: 'invalid_window',
            param,
          });
        }
      }
    } finally {
      await app.close();
    }
  });
});
