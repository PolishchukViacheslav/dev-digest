/**
 * Runtime configuration, read once from the environment. The server never reads
 * secrets: it talks to the local DevDigest API, which owns the GitHub token and
 * the LLM keys.
 */
export interface Config {
  /** Base URL of the DevDigest API, without a trailing slash. */
  apiUrl: string;
  /** Per-request timeout for API calls. */
  requestTimeoutMs: number;
  /** How long run_agent_on_pr waits for a review run to finish. */
  runTimeoutMs: number;
  /** Poll interval while waiting for a run. */
  pollIntervalMs: number;
}

const DEFAULT_API_URL = 'http://localhost:3001';

function positiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer (got "${raw}")`);
  }
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw = env.DEVDIGEST_API_URL?.trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`DEVDIGEST_API_URL is not a valid URL: "${raw}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`DEVDIGEST_API_URL must be http(s): "${raw}"`);
  }
  return {
    apiUrl: url.origin + url.pathname.replace(/\/+$/, ''),
    requestTimeoutMs: positiveInt(env.DEVDIGEST_REQUEST_TIMEOUT_MS, 60_000, 'DEVDIGEST_REQUEST_TIMEOUT_MS'),
    runTimeoutMs: positiveInt(env.DEVDIGEST_RUN_TIMEOUT_MS, 300_000, 'DEVDIGEST_RUN_TIMEOUT_MS'),
    pollIntervalMs: positiveInt(env.DEVDIGEST_POLL_INTERVAL_MS, 2_000, 'DEVDIGEST_POLL_INTERVAL_MS'),
  };
}
