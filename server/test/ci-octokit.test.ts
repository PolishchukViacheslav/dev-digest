// Covers the Octokit adapter calls the CI export and refresh depend on (GitHub API faked at the Octokit boundary):
// - commitFiles builds on the existing devdigest/ci branch, or on the base when the branch is missing
// - resetToBase moves an existing branch onto the base head (Q21: no open PR → reset, then a new PR)
// - the committed tree carries every file's text unchanged, in one commit
// - a non-404 error while reading the branch is not mistaken for "branch missing"
// - listWorkflowRuns asks for completed pull_request runs created since the installation, in GitHub's date format
// - getRepoVisibility reads `visibility` from GET /repos/{owner}/{repo}, falling back to `private`
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

const REPO = { owner: 'acme', name: 'widgets' };
const BRANCH_SHA = '1'.repeat(40);
const BASE_SHA = '2'.repeat(40);

/** The few Octokit REST calls commitFiles and listWorkflowRuns make, recorded. */
function fakeOctokit(opts: { branchExists: boolean; branchError?: { status: number } }) {
  const git = {
    getRef: vi.fn(async ({ ref }: { ref: string }) => {
      if (ref === 'heads/devdigest/ci') {
        if (opts.branchError) throw Object.assign(new Error('boom'), opts.branchError);
        if (!opts.branchExists) throw Object.assign(new Error('Not Found'), { status: 404 });
        return { data: { object: { sha: BRANCH_SHA } } };
      }
      return { data: { object: { sha: BASE_SHA } } };
    }),
    getCommit: vi.fn(async ({ commit_sha }: { commit_sha: string }) => ({ data: { tree: { sha: `tree-of-${commit_sha}` } } })),
    createTree: vi.fn(async () => ({ data: { sha: 'new-tree' } })),
    createCommit: vi.fn(async () => ({ data: { sha: 'new-commit' } })),
    updateRef: vi.fn(async () => ({ data: {} })),
    createRef: vi.fn(async () => ({ data: {} })),
  };
  const actions = { listWorkflowRuns: vi.fn(async () => ({ data: { workflow_runs: [] } })) };
  return { rest: { git, actions } };
}

const clientWith = (octokit: ReturnType<typeof fakeOctokit>) =>
  Object.assign(new OctokitGitHubClient('test-token'), { octokit }) as OctokitGitHubClient;

const payload = (resetToBase: boolean) => ({
  branch: 'devdigest/ci',
  base: 'main',
  message: 'Add DevDigest CI review',
  resetToBase,
  files: [
    { path: '.devdigest/runner/index.js', contents: 'export const ok = "✓";\n' },
    { path: '.github/workflows/devdigest-review.yml', contents: 'name: DevDigest Review\n' },
  ],
});

describe('OctokitGitHubClient (CI calls)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('adds a commit on top of the existing branch when resetToBase is false (update of the open PR)', async () => {
    const octokit = fakeOctokit({ branchExists: true });
    await clientWith(octokit).commitFiles(REPO, payload(false));
    // the new commit's parent is the branch head, and the branch ref is moved to it
    expect(octokit.rest.git.createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: [BRANCH_SHA], tree: 'new-tree' }));
    expect(octokit.rest.git.createTree).toHaveBeenCalledWith(expect.objectContaining({ base_tree: `tree-of-${BRANCH_SHA}` }));
    expect(octokit.rest.git.updateRef).toHaveBeenCalledWith(expect.objectContaining({ ref: 'heads/devdigest/ci', sha: 'new-commit', force: true }));
  });

  it('resets an existing branch onto the base head when resetToBase is true (Q21)', async () => {
    const octokit = fakeOctokit({ branchExists: true });
    await clientWith(octokit).commitFiles(REPO, payload(true));
    // the old branch history is dropped: the commit sits directly on main's head
    expect(octokit.rest.git.createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: [BASE_SHA] }));
    expect(octokit.rest.git.createTree).toHaveBeenCalledWith(expect.objectContaining({ base_tree: `tree-of-${BASE_SHA}` }));
    expect(octokit.rest.git.updateRef).toHaveBeenCalledWith(expect.objectContaining({ sha: 'new-commit', force: true }));
    expect(octokit.rest.git.createRef).not.toHaveBeenCalled();
  });

  it('creates the branch from the base when it does not exist, with every file in one tree', async () => {
    const octokit = fakeOctokit({ branchExists: false });
    await clientWith(octokit).commitFiles(REPO, payload(false));
    // one commit on the base head, a new ref, and the files' text unchanged
    expect(octokit.rest.git.createCommit).toHaveBeenCalledTimes(1);
    expect(octokit.rest.git.createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: [BASE_SHA] }));
    expect(octokit.rest.git.createRef).toHaveBeenCalledWith(expect.objectContaining({ ref: 'refs/heads/devdigest/ci', sha: 'new-commit' }));
    expect(octokit.rest.git.createTree).toHaveBeenCalledWith(
      expect.objectContaining({
        tree: [
          { path: '.devdigest/runner/index.js', mode: '100644', type: 'blob', content: 'export const ok = "✓";\n' },
          { path: '.github/workflows/devdigest-review.yml', mode: '100644', type: 'blob', content: 'name: DevDigest Review\n' },
        ],
      }),
    );
  });

  it('does not treat a permission error on the branch as "branch missing"', async () => {
    const octokit = fakeOctokit({ branchExists: true, branchError: { status: 403 } });
    // a 403 must surface (the export reports it) instead of silently forking from the base
    await expect(clientWith(octokit).commitFiles(REPO, payload(false))).rejects.toMatchObject({ status: 403 });
    expect(octokit.rest.git.createCommit).not.toHaveBeenCalled();
  });

  it('lists completed pull_request runs created since the installation, without milliseconds', async () => {
    const octokit = fakeOctokit({ branchExists: true });
    await clientWith(octokit).listWorkflowRuns(REPO, 'devdigest-review.yml', { createdSince: '2026-12-01T08:30:15.123Z' });
    // GitHub's `created` filter takes YYYY-MM-DDTHH:MM:SSZ
    expect(octokit.rest.actions.listWorkflowRuns).toHaveBeenCalledWith(
      expect.objectContaining({
        workflow_id: 'devdigest-review.yml',
        event: 'pull_request',
        status: 'completed',
        created: '>=2026-12-01T08:30:15Z',
      }),
    );
  });

  it('reads the repository visibility, falling back to the private flag when GitHub omits it', async () => {
    const answers = [
      { visibility: 'public', private: false },
      { visibility: 'internal', private: true },
      { private: true },
      { private: false },
    ];
    const get = vi.fn(async () => ({ data: answers.shift() }));
    const client = Object.assign(new OctokitGitHubClient('test-token'), {
      octokit: { rest: { repos: { get } } },
    }) as OctokitGitHubClient;
    // one GET /repos/{owner}/{repo} per call; `visibility` wins, `private` is the fallback
    expect(await client.getRepoVisibility(REPO)).toBe('public');
    expect(await client.getRepoVisibility(REPO)).toBe('internal');
    expect(await client.getRepoVisibility(REPO)).toBe('private');
    expect(await client.getRepoVisibility(REPO)).toBe('public');
    expect(get).toHaveBeenCalledWith({ owner: 'acme', repo: 'widgets' });
  });
});
