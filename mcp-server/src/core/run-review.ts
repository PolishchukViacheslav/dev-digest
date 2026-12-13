/**
 * Starts one review run through the API and waits for it to finish, so the
 * agent gets a finished result from one tool call instead of juggling
 * create_run / poll_status / fetch_findings itself.
 */
import type { DevDigestApi } from '../api/client.js';
import type { ApiRunSummary } from '../api/types.js';
import { ToolInputError } from './errors.js';

export const FINAL_STATUSES = new Set(['done', 'failed', 'cancelled']);

export interface WaitOptions {
  timeoutMs: number;
  pollMs: number;
  /** Called after every poll with the time spent waiting (drives MCP progress notifications). */
  onPoll?: (elapsedMs: number) => void;
  /** Stops waiting when the client cancels the tool call; the run itself keeps going. */
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface RunOutcome {
  runId: string;
  /** Last seen summary of the run; status stays "running" when the wait timed out. */
  run: ApiRunSummary | null;
  timedOut: boolean;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function runReviewAndWait(
  api: DevDigestApi,
  pull: { id: string; number: number },
  agentId: string,
  opts: WaitOptions,
): Promise<RunOutcome> {
  // GET /pulls/:id refreshes the PR files from GitHub; without them the reviewer
  // gets an empty diff and "approves" in a second (server INSIGHTS, 2026-11-30).
  const detail = await api.getPull(pull.id);
  if (detail.files.length === 0) {
    throw new ToolInputError(`PR #${pull.number} has no changed files on GitHub, so there is nothing to review.`);
  }

  const { runs } = await api.startReview(pull.id, agentId);
  const runId = runs.find((r) => r.agent_id === agentId)?.run_id ?? runs[0]?.run_id;
  if (!runId) throw new Error('DevDigest accepted the review request but returned no run id');

  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const started = now();
  const deadline = started + opts.timeoutMs;
  let last: ApiRunSummary | null = null;
  while (true) {
    const all = await api.listRuns(pull.id);
    last = all.find((r) => r.run_id === runId) ?? last;
    if (last?.status && FINAL_STATUSES.has(last.status)) return { runId, run: last, timedOut: false };
    if (now() >= deadline || opts.signal?.aborted) return { runId, run: last, timedOut: true };
    opts.onPoll?.(now() - started);
    await sleep(opts.pollMs);
  }
}
