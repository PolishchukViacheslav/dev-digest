/**
 * Turns what a user types ("owner/name", "Security Reviewer", PR #3) into
 * DevDigest ids. Every miss throws a ToolInputError that lists the valid
 * values or names the tool to call next, so the agent can self-correct.
 */
import { ApiError, type DevDigestApi } from '../api/client.js';
import type { ApiAgent, ApiPull, ApiRepo } from '../api/types.js';
import { ToolInputError } from './errors.js';

const MAX_LISTED = 15;

function listed(values: string[]): string {
  const head = values.slice(0, MAX_LISTED).join(', ');
  return values.length > MAX_LISTED ? `${head}, … (${values.length} total)` : head;
}

/** Matches the DevDigest repo id, "owner/name" exactly (case-insensitive), or a bare repo name when it is unique. */
export function matchRepo(repos: ApiRepo[], input: string): ApiRepo {
  // The DevDigest repo id (the uuid in /repos/<id>/pulls/<n> URLs) works too.
  const byId = repos.find((r) => r.id === input.trim());
  if (byId) return byId;
  const needle = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').toLowerCase();
  const exact = repos.filter((r) => r.full_name.toLowerCase() === needle);
  const byName = needle.includes('/') ? [] : repos.filter((r) => r.name.toLowerCase() === needle);
  const hits = exact.length > 0 ? exact : byName;
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) {
    throw new ToolInputError(`Repo "${input}" is ambiguous: ${listed(hits.map((r) => r.full_name))}. Pass it as owner/name.`);
  }
  if (repos.length === 0) {
    throw new ToolInputError('No repos are imported in DevDigest yet. Import the repo in the DevDigest UI (Add repo) first.');
  }
  throw new ToolInputError(
    `Repo "${input}" is not imported in DevDigest. Imported repos: ${listed(repos.map((r) => r.full_name))}.`,
  );
}

/**
 * Matches an agent by id, by exact name (case-insensitive), or by a unique name
 * fragment. A disabled agent is refused for new runs; its past reviews stay readable.
 */
export function matchAgent(agents: ApiAgent[], input: string, opts: { allowDisabled?: boolean } = {}): ApiAgent {
  const needle = input.trim().toLowerCase();
  const byId = agents.find((a) => a.id === input.trim());
  const exact = agents.filter((a) => a.name.toLowerCase() === needle);
  const partial = agents.filter((a) => a.name.toLowerCase().includes(needle));
  const hit = byId ?? (exact.length === 1 ? exact[0] : partial.length === 1 ? partial[0] : undefined);
  const names = listed(agents.map((a) => a.name));
  if (!hit) {
    const why = partial.length > 1 ? 'matches several agents' : 'is not a DevDigest agent';
    throw new ToolInputError(`Agent "${input}" ${why}. Available agents: ${names}. Call list_agents for ids.`);
  }
  if (!hit.enabled && !opts.allowDisabled) {
    throw new ToolInputError(`Agent "${hit.name}" is disabled in DevDigest. Enable it on the Agents page or pick another: ${names}.`);
  }
  return hit;
}

export interface ResolvedPull {
  repo: ApiRepo;
  pull: ApiPull & { id: string };
}

/** Resolves repo + PR number to the DevDigest PR id (the API imports older PRs from GitHub). */
export async function resolvePull(api: DevDigestApi, repoInput: string, number: number): Promise<ResolvedPull> {
  const repo = matchRepo(await api.listRepos(), repoInput);
  let pull: ApiPull;
  try {
    pull = await api.getPullByNumber(repo.id, number);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new ToolInputError(
        `PR #${number} does not exist in ${repo.full_name}. Check the number with \`gh pr list -R ${repo.full_name} --state all\` or the GitHub MCP list_pull_requests tool.`,
      );
    }
    throw err;
  }
  if (!pull.id) throw new ToolInputError(`PR #${number} of ${repo.full_name} has no DevDigest id yet; open it once in the DevDigest UI.`);
  return { repo, pull: { ...pull, id: pull.id } };
}
