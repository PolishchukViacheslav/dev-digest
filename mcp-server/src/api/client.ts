/**
 * HTTP client for the DevDigest API.
 *
 * This is the real permission boundary of the MCP server, not the tool
 * annotations: every request must match ALLOWED_ROUTES. The server can read
 * repos, agents, PRs, runs, reviews, conventions and the blast map, and it
 * can start a review run. It cannot edit agents, settings, repos or findings,
 * because no such route is on the list.
 *
 * Two allowed GETs write to DevDigest's DB as a side effect, both refreshing
 * data mirrored from GitHub, never data a user authored:
 *   GET /repos/:id/pulls/:number  imports the PR row when it is not stored yet
 *   GET /pulls/:id                re-syncs the PR's files and commits
 * The read tools that use them keep readOnlyHint: they change no state a user
 * or reviewer sees as theirs, the same as opening the PR page in the UI.
 */
import type { Config } from '../config.js';
import { log } from '../log.js';
import type {
  ApiAgent,
  ApiBlastRadius,
  ApiConventions,
  ApiPull,
  ApiPullDetail,
  ApiRepo,
  ApiReview,
  ApiRunSummary,
  ApiStartedRun,
} from './types.js';

type Method = 'GET' | 'POST';

const ID = '[A-Za-z0-9-]+';

/** Every API call the server may make. Anything else is rejected before fetch. */
export const ALLOWED_ROUTES: ReadonlyArray<{ method: Method; pattern: RegExp }> = [
  { method: 'GET', pattern: /^\/repos$/ },
  { method: 'GET', pattern: /^\/agents$/ },
  { method: 'GET', pattern: new RegExp(`^/repos/${ID}/pulls/\\d+$`) },
  { method: 'GET', pattern: new RegExp(`^/repos/${ID}/conventions$`) },
  { method: 'GET', pattern: new RegExp(`^/pulls/${ID}$`) },
  { method: 'GET', pattern: new RegExp(`^/pulls/${ID}/runs$`) },
  { method: 'GET', pattern: new RegExp(`^/pulls/${ID}/reviews$`) },
  { method: 'GET', pattern: new RegExp(`^/pulls/${ID}/blast$`) },
  { method: 'POST', pattern: new RegExp(`^/pulls/${ID}/review$`) },
];

export function isAllowedRoute(method: Method, path: string): boolean {
  return ALLOWED_ROUTES.some((r) => r.method === method && r.pattern.test(path));
}

/** A failed API call: HTTP status plus the API's own error code/message when present. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface DevDigestApi {
  listRepos(): Promise<ApiRepo[]>;
  listAgents(): Promise<ApiAgent[]>;
  /** Finds a PR by number; the API imports it from GitHub when it is not stored yet. */
  getPullByNumber(repoId: string, number: number): Promise<ApiPull>;
  /** PR detail. Side effect on the API: refreshes the PR files from GitHub (a review needs them). */
  getPull(pullId: string): Promise<ApiPullDetail>;
  listRuns(pullId: string): Promise<ApiRunSummary[]>;
  listReviews(pullId: string): Promise<ApiReview[]>;
  getConventions(repoId: string): Promise<ApiConventions>;
  startReview(pullId: string, agentId: string): Promise<{ runs: ApiStartedRun[] }>;
  /** The PR's blast radius, read from the repo-intel index (no LLM). */
  getBlast(pullId: string): Promise<ApiBlastRadius>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function createApiClient(
  config: Pick<Config, 'apiUrl' | 'requestTimeoutMs'>,
  fetchImpl: FetchLike = fetch,
): DevDigestApi {
  async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
    if (!isAllowedRoute(method, path)) {
      throw new ApiError(0, 'route_not_allowed', `devdigest-mcp may not call ${method} ${path}`);
    }
    const url = config.apiUrl + path;
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method,
        headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(config.requestTimeoutMs),
      });
    } catch (err) {
      log.warn('DevDigest API unreachable', { method, path, err: String(err) });
      throw new ApiError(
        0,
        'api_unreachable',
        `DevDigest API is not reachable at ${config.apiUrl}. Start it with ./scripts/dev.sh (or set DEVDIGEST_API_URL).`,
      );
    }
    const text = await res.text();
    const json = text ? safeJson(text) : undefined;
    if (!res.ok) {
      const apiErr = (json as { error?: { code?: string; message?: string } } | undefined)?.error;
      throw new ApiError(res.status, apiErr?.code ?? `http_${res.status}`, apiErr?.message ?? (text.slice(0, 200) || res.statusText));
    }
    return json as T;
  }

  const id = encodeURIComponent;
  return {
    listRepos: () => request('GET', '/repos'),
    listAgents: () => request('GET', '/agents'),
    getPullByNumber: (repoId, number) => request('GET', `/repos/${id(repoId)}/pulls/${number}`),
    getPull: (pullId) => request('GET', `/pulls/${id(pullId)}`),
    listRuns: (pullId) => request('GET', `/pulls/${id(pullId)}/runs`),
    listReviews: (pullId) => request('GET', `/pulls/${id(pullId)}/reviews`),
    getConventions: (repoId) => request('GET', `/repos/${id(repoId)}/conventions`),
    startReview: (pullId, agentId) => request('POST', `/pulls/${id(pullId)}/review`, { agentId }),
    getBlast: (pullId) => request('GET', `/pulls/${id(pullId)}/blast`),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
