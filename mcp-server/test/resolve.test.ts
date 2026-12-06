import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { ToolInputError } from '../src/core/errors.js';
import { matchAgent, matchRepo, resolvePull } from '../src/core/resolve.js';
import { AGENTS, REPOS } from './fixtures.js';
import { fakeApi } from './helpers.js';

describe('matchRepo', () => {
  it('matches owner/name case-insensitively and accepts a GitHub URL', () => {
    expect(matchRepo(REPOS, 'AI-Agentic-Engineering-Neo/dev-digest').id).toBe('r-up');
    expect(matchRepo(REPOS, 'https://github.com/acme/payments-api.git').id).toBe('r-acme');
  });
  it('accepts the DevDigest repo id', () => {
    expect(matchRepo(REPOS, 'r-fork').full_name).toBe('PolishchukViacheslav/dev-digest');
  });
  it('accepts a bare name only when it is unique', () => {
    expect(matchRepo(REPOS, 'payments-api').id).toBe('r-acme');
    expect(() => matchRepo(REPOS, 'dev-digest')).toThrow(/ambiguous.*owner\/name/);
  });
  it('lists the imported repos when nothing matches', () => {
    expect(() => matchRepo(REPOS, 'nope/nope')).toThrow(/not imported in DevDigest\. Imported repos: ai-agentic-engineering-neo\/dev-digest/);
  });
});

describe('matchAgent', () => {
  it('matches by id, exact name or unique fragment', () => {
    expect(matchAgent(AGENTS, 'a-gen').name).toBe('General Reviewer');
    expect(matchAgent(AGENTS, 'security reviewer').id).toBe('a-sec');
    expect(matchAgent(AGENTS, 'Security').id).toBe('a-sec');
  });
  it('names the available agents and the next tool on a miss', () => {
    expect(() => matchAgent(AGENTS, 'Style Reviewer')).toThrow(/Available agents: General Reviewer, Security Reviewer.*list_agents/);
    expect(() => matchAgent(AGENTS, 'Reviewer')).toThrow(/matches several agents/);
  });
  it('refuses a disabled agent with a way out', () => {
    expect(() => matchAgent(AGENTS, 'Performance Reviewer')).toThrow(/disabled/);
  });
});

describe('resolvePull', () => {
  it('returns the DevDigest PR id for repo + number', async () => {
    const api = fakeApi({
      listRepos: async () => REPOS,
      getPullByNumber: async (repoId, n) => ({ id: `${repoId}-${n}`, number: n, title: 't', status: 'closed', head_sha: 's' }),
    });
    const { repo, pull } = await resolvePull(api, 'ai-agentic-engineering-neo/dev-digest', 3);
    expect(repo.id).toBe('r-up');
    expect(pull.id).toBe('r-up-3');
  });
  it('turns an API 404 into a hint to check the number', async () => {
    const api = fakeApi({
      listRepos: async () => REPOS,
      getPullByNumber: async () => {
        throw new ApiError(404, 'not_found', 'PR #999 does not exist');
      },
    });
    const err = await resolvePull(api, 'acme/payments-api', 999).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolInputError);
    expect((err as Error).message).toMatch(/gh pr list -R acme\/payments-api/);
  });
});
