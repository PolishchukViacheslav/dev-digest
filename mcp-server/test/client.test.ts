import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, isAllowedRoute } from '../src/api/client.js';

const cfg = { apiUrl: 'http://api.test', requestTimeoutMs: 1_000 };

describe('isAllowedRoute', () => {
  it('allows the read routes the tools use and the review trigger', () => {
    expect(isAllowedRoute('GET', '/repos')).toBe(true);
    expect(isAllowedRoute('GET', '/agents')).toBe(true);
    expect(isAllowedRoute('GET', '/repos/abc-1/pulls/3')).toBe(true);
    expect(isAllowedRoute('GET', '/pulls/abc-1/reviews')).toBe(true);
    expect(isAllowedRoute('GET', '/pulls/abc-1/blast')).toBe(true);
    expect(isAllowedRoute('POST', '/pulls/abc-1/review')).toBe(true);
  });

  it('rejects writes the server must never make', () => {
    expect(isAllowedRoute('POST', '/agents')).toBe(false);
    expect(isAllowedRoute('POST', '/findings/abc/dismiss')).toBe(false);
    expect(isAllowedRoute('POST', '/repos/abc/resync')).toBe(false);
    expect(isAllowedRoute('GET', '/pulls/abc/../../settings')).toBe(false);
    expect(isAllowedRoute('POST', '/pulls/abc/reviews')).toBe(false);
    expect(isAllowedRoute('POST', '/pulls/abc/blast')).toBe(false);
  });
});

describe('createApiClient', () => {
  it('sends the review trigger as JSON and returns the parsed body', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ runs: [{ run_id: 'r1' }] }), { status: 200 }));
    const api = createApiClient(cfg, fetchImpl);
    const out = await api.startReview('pr-1', 'agent-1');
    expect(out.runs[0]?.run_id).toBe('r1');
    expect(fetchImpl).toHaveBeenCalledWith('http://api.test/pulls/pr-1/review', expect.objectContaining({ method: 'POST', body: '{"agentId":"agent-1"}' }));
  });

  it("surfaces the API's own error code and message", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'not_found', message: 'Pull request not found' } }), { status: 404 }));
    const api = createApiClient(cfg, fetchImpl);
    await expect(api.getPull('x')).rejects.toMatchObject({ status: 404, code: 'not_found', message: 'Pull request not found' });
  });

  it('turns a network failure into an actionable error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const api = createApiClient(cfg, fetchImpl);
    const err = await api.listRepos().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('api_unreachable');
    expect((err as ApiError).message).toContain('./scripts/dev.sh');
  });

  it('encodes ids so they cannot escape the allowed path', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const api = createApiClient(cfg, fetchImpl);
    await expect(api.getPull('../settings')).rejects.toMatchObject({ code: 'route_not_allowed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
