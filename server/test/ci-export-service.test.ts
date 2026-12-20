// Covers:
// - preview lists manifest, skills, memory, runner (size only) and the CI file, in that order (CI-AC3)
// - only the CI file is editable; runner files carry no contents; an empty memory.jsonl is still listed (CI-AC15)
// - the manifest carries the agent's ci_fail_on, version and strategy (CI-AC23); skill slugs come from skill names
// - preview refuses an unknown agent, an unimported repo and a missing runner bundle
// - open_pr writes one commit on devdigest/ci and opens a PR, or adds a commit to the open one (CI-AC5, CI-AC24)
// - with no open PR the branch is reset to the default branch and a new PR is opened (CI-AC24, Q21)
// - the runner is committed with the exact bytes of every built file, also the real agent-runner/dist (CI-AC5)
// - a repository served by another agent or target is refused with 409 before any GitHub call (CI-AC7, Q1-b, Q2)
// - invalid CI file, GitHub error, missing token and missing bundle store nothing and say why (CI-AC7)
// - zip holds exactly the preview paths with the runner bytes, and records a manual installation (CI-AC6)
// - FileSystemRunnerBundle reads real bytes and refuses a missing, partial, empty or oversized build
// - memory.jsonl of a repository that is not private (public, internal, or visibility unknown) leaves out global
//   entries learned in other repositories; GitHub is asked for the visibility only when such an entry exists
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { unzipSync } from 'fflate';
import { parse as yamlParse } from 'yaml';
import { CiExport, type CiExportInput, type CiFile, type CiInstallation, type CiMemoryEntry, type RepoVisibility } from '@devdigest/shared';
import { CiExportService } from '../src/modules/ci/application/export.service.js';
import { FileSystemRunnerBundle } from '../src/modules/ci/infrastructure/runner-bundle.js';
import { RUNNER_BUNDLE_DIR } from '../src/modules/ci/wiring.js';
import { AppError } from '../src/platform/errors.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import type {
  CiStore,
  CiAgentSource,
  CiInstallationWrite,
  CiRepoInstallation,
  RunnerBundleLoad,
  RunnerBundleSource,
  ShellSyntaxCheck,
  CiLogger,
} from '../src/modules/ci/ports.js';

const WS = 'ws-1';
const AGENT = {
  id: 'agent-1',
  name: 'Security Agent',
  provider: 'openrouter',
  model: 'm-1',
  systemPrompt: 'Be careful.',
  strategy: 'map-reduce',
  ciFailOn: 'warning',
  version: 3,
};
const REPO = { id: 'repo-1', fullName: 'acme/widgets', defaultBranch: 'main' };
const RUNNER_INDEX = Buffer.from('export const ok = "✓ ünïcode";\n', 'utf-8');
const RUNNER_CHUNK = Buffer.from('export default 1;\n', 'utf-8');

// ---------------------------------------------------------------- fakes (ports only)
class FakeStore {
  installations: Array<CiRepoInstallation> = [];
  upserts: CiInstallationWrite[] = [];
  repo: typeof REPO | null = REPO;
  memory: Awaited<ReturnType<CiStore['memoryForExport']>> = [];

  async findRepoByFullName() {
    return this.repo;
  }
  async memoryForExport() {
    return this.memory;
  }
  async installationForRepo(_ws: string, repo: string) {
    return this.installations.find((i) => i.installation.repo === repo) ?? null;
  }
  async upsertInstallation(_ws: string, rec: CiInstallationWrite) {
    this.upserts.push(rec);
    const row: CiInstallation = {
      ...rec,
      id: `inst-${this.upserts.length}`,
      installed_at: '2026-12-20T10:00:00.000Z',
      update_available: false,
      runs_ingested: rec.target_type === 'gha',
      last_run: null,
    };
    this.installations = [
      ...this.installations.filter((i) => i.installation.repo !== rec.repo),
      { installation: row, agentName: 'Security Agent' },
    ];
    return row;
  }
}

class FakeAgents implements CiAgentSource {
  agent: typeof AGENT | null = AGENT;
  skills = [
    { name: 'SQL injection', body: '# SQL\nUse params.' },
    { name: 'XSS', body: '# XSS\nEscape.' },
  ];
  async getAgent() {
    return this.agent;
  }
  async linkedSkills() {
    return this.skills;
  }
}

class FakeBundle implements RunnerBundleSource {
  result: RunnerBundleLoad = {
    ok: true,
    files: [
      { path: 'index.js', bytes: RUNNER_INDEX },
      { path: '300.index.js', bytes: RUNNER_CHUNK },
    ],
  };
  async load() {
    return this.result;
  }
}

const shellOk: ShellSyntaxCheck = { check: async () => ({ valid: true }) };

/** A MockGitHubClient that counts every call and whose commit can fail (a read-only token). */
class CountingGitHub extends MockGitHubClient {
  calls: string[] = [];
  failWith: Error | null = null;
  override async findOpenPr(...args: Parameters<MockGitHubClient['findOpenPr']>) {
    this.calls.push('findOpenPr');
    return super.findOpenPr(...args);
  }
  override async commitFiles(...args: Parameters<MockGitHubClient['commitFiles']>) {
    this.calls.push('commitFiles');
    if (this.failWith) throw this.failWith;
    return super.commitFiles(...args);
  }
  override async openPullRequest(...args: Parameters<MockGitHubClient['openPullRequest']>) {
    this.calls.push('openPullRequest');
    return super.openPullRequest(...args);
  }
  /** What GitHub says about the repository, or the error it fails with. */
  visibility: RepoVisibility | Error = 'private';
  override async getRepoVisibility() {
    this.calls.push('getRepoVisibility');
    if (this.visibility instanceof Error) throw this.visibility;
    return this.visibility;
  }
}

const input = (over: Partial<CiExportInput> = {}): CiExportInput => ({
  repo: REPO.fullName,
  target: 'gha',
  action: 'open_pr',
  post_as: 'github_review',
  triggers: ['opened', 'synchronize'],
  ci_file_override: null,
  ...over,
});

const committedRunner = (github: MockGitHubClient, n = 0) =>
  Object.fromEntries(
    github.committed[n]!.files.filter((f) => f.path.startsWith('.devdigest/runner/')).map((f) => [f.path, f.contents]),
  );

describe('CiExportService', () => {
  let store: FakeStore;
  let agents: FakeAgents;
  let bundle: FakeBundle;
  let github: CountingGitHub;
  let logger: CiLogger & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  let service: CiExportService;
  let tmp = '';

  const serviceWith = (over: Partial<ConstructorParameters<typeof CiExportService>[0]> = {}) =>
    new CiExportService({
      store: store as unknown as CiStore,
      agentSource: agents,
      runnerBundle: bundle,
      shellCheck: shellOk,
      github: () => github,
      logger,
      ...over,
    });

  beforeEach(() => {
    store = new FakeStore();
    agents = new FakeAgents();
    bundle = new FakeBundle();
    github = new CountingGitHub();
    logger = { info: vi.fn(), warn: vi.fn() };
    service = serviceWith();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    tmp = '';
  });

  // ------------------------------------------------------------ preview
  describe('preview', () => {
    it('lists manifest, skills, memory, runner (size only) and the CI file in order (CI-AC3)', async () => {
      store.memory = [
        { id: 'm1', scope: 'repo', kind: 'convention', content: 'use params', confidence: 0.9, sources: [], updated_at: '2026-12-01T00:00:00.000Z' },
      ];
      const result = await service.preview(WS, AGENT.id, input({ action: 'preview' }));

      // the answer is a CiExport with no installation and no PR yet
      expect(CiExport.safeParse(result).success).toBe(true);
      expect(result).toMatchObject({ installation: null, pr_url: null });
      // order is part of the contract: manifest, skills..., memory, runner..., ci file
      expect(result.files.map((f) => f.kind)).toEqual(['manifest', 'skill', 'skill', 'memory', 'runner', 'runner', 'ci_file']);
      expect(result.files.map((f) => f.path)).toEqual([
        '.devdigest/agents/security-agent.yaml',
        '.devdigest/skills/sql-injection.md',
        '.devdigest/skills/xss.md',
        '.devdigest/memory.jsonl',
        '.devdigest/runner/index.js',
        '.devdigest/runner/300.index.js',
        '.github/workflows/devdigest-review.yml',
      ]);

      // runner shows its byte size only; only the CI file can be edited
      const runner = result.files.filter((x) => x.kind === 'runner');
      expect(runner.map((f) => f.contents)).toEqual([null, null]);
      expect(runner.map((f) => f.size_bytes)).toEqual([RUNNER_INDEX.length, RUNNER_CHUNK.length]);
      expect(result.files.filter((f) => f.editable).map((f) => f.kind)).toEqual(['ci_file']);
      // every other file shows its own content, and its size matches that content
      for (const f of result.files.filter((x) => x.kind !== 'runner')) {
        expect(f.size_bytes).toBe(Buffer.byteLength(f.contents!, 'utf-8'));
      }
      // nothing is stored or pushed by a preview
      expect(store.upserts).toHaveLength(0);
      expect(github.calls).toEqual([]);
    });

    it('still lists an empty memory.jsonl when there is no memory (CI-AC15)', async () => {
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      // the file always ships, empty when nothing is exported
      expect(files.find((f) => f.kind === 'memory')).toMatchObject({ path: '.devdigest/memory.jsonl', contents: '', size_bytes: 0 });
    });

    it("manifest carries the agent's ci_fail_on, version and strategy, with skill slugs from the names (CI-AC23)", async () => {
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      const manifest = yamlParse(files[0]!.contents!);
      // the gate policy chosen in the studio must travel to CI
      expect(manifest).toMatchObject({
        ci_fail_on: 'warning',
        manifest_version: 3,
        strategy: 'map-reduce',
        skills: ['sql-injection', 'xss'],
      });
    });

    it('refuses an unknown agent, an unimported repo and a missing runner bundle with a coded error', async () => {
      agents.agent = null;
      // no agent → 404
      await expect(service.preview(WS, AGENT.id, input())).rejects.toMatchObject({ code: 'agent_not_found', statusCode: 404 });
      agents.agent = AGENT;

      store.repo = null;
      // only imported repositories can be targets
      await expect(service.preview(WS, AGENT.id, input())).rejects.toMatchObject({ code: 'repo_not_found', statusCode: 404 });
      store.repo = REPO;

      bundle.result = { ok: false, reason: 'index.js is missing from /x' };
      const err = await service.preview(WS, AGENT.id, input()).catch((e) => e);
      // the spec's fix text plus the concrete reason
      expect(err).toMatchObject({ code: 'runner_bundle_missing', statusCode: 409 });
      expect(err.message).toMatch(/^Runner bundle missing: build agent-runner first/);
      expect(err.message).toContain('index.js is missing');
    });
  });

  // ------------------------------------------------------------ memory published with the repository
  describe('memory.jsonl of a repository that is not private', () => {
    const own: CiMemoryEntry = {
      id: 'own',
      scope: 'repo',
      kind: 'convention',
      content: 'own rule',
      confidence: 0.9,
      sources: [{ pr: 1, context: 'c', repo_id: REPO.id }],
      updated_at: '2026-12-02T00:00:00.000Z',
    };
    const foreign: CiMemoryEntry = {
      id: 'foreign',
      scope: 'global',
      kind: 'decision',
      content: 'learned in a private repository',
      confidence: 0.8,
      sources: [{ pr: 9, context: 'internal plan', repo_id: 'repo-private' }],
      updated_at: '2026-12-03T00:00:00.000Z',
    };
    const memoryIds = (files: Array<Pick<CiFile, 'kind' | 'contents'>>) =>
      (files.find((f) => f.kind === 'memory')!.contents ?? '')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line).id as string);

    beforeEach(() => {
      store.memory = [own, foreign];
    });

    it('leaves out global entries learned in other repositories when GitHub says the repository is public', async () => {
      github.visibility = 'public';
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      // the foreign entry is not published; one read call tells the visibility
      expect(memoryIds(files)).toEqual(['own']);
      expect(github.calls).toEqual(['getRepoVisibility']);

      github.calls = [];
      await service.install(WS, AGENT.id, input());
      // Install commits the same memory.jsonl, within the GitHub call budget (≤ 8)
      const committed = github.committed[0]!.files.find((f) => f.path === '.devdigest/memory.jsonl')!;
      expect(memoryIds([{ kind: 'memory', contents: committed.contents }])).toEqual(['own']);
      expect(github.calls).toEqual(['getRepoVisibility', 'findOpenPr', 'commitFiles', 'openPullRequest']);
    });

    it('keeps them for a private repository, and treats internal or unknown visibility as public', async () => {
      github.visibility = 'private';
      // Q4: a private repository gets the global entries too
      expect(memoryIds((await service.preview(WS, AGENT.id, input({ action: 'preview' }))).files)).toEqual(['foreign', 'own']);

      github.visibility = 'internal';
      // every member of the enterprise can read an internal repository
      expect(memoryIds((await service.preview(WS, AGENT.id, input({ action: 'preview' }))).files)).toEqual(['own']);

      github.visibility = new Error('Bad credentials');
      // GitHub cannot tell: fail closed, and say why in the log
      expect(memoryIds((await service.preview(WS, AGENT.id, input({ action: 'preview' }))).files)).toEqual(['own']);
      expect(logger.warn).toHaveBeenCalledWith('ci.export.visibility_unknown', { repo: 'acme/widgets', reason: 'Bad credentials' });

      const noToken = serviceWith({
        github: () => Promise.reject(new AppError('config_error', 'GITHUB_TOKEN is not configured', 400)),
      });
      // no token: Preview still works and stays closed
      expect(memoryIds((await noToken.preview(WS, AGENT.id, input({ action: 'preview' }))).files)).toEqual(['own']);
    });

    it('does not ask GitHub when no global entry comes from another repository', async () => {
      store.memory = [own, { ...foreign, sources: [{ pr: 2, context: 'c', repo_id: REPO.id }] }];
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      // nothing to protect: no visibility call, every entry published
      expect(memoryIds(files)).toEqual(['foreign', 'own']);
      expect(github.calls).toEqual([]);
    });
  });

  // ------------------------------------------------------------ install
  describe('install open_pr', () => {
    it('writes one commit on devdigest/ci from the default branch and opens a PR, storing a pr_open installation (CI-AC5)', async () => {
      const result = await service.install(WS, AGENT.id, input());

      // exactly one commit and one PR for a fresh installation, the branch starting from the default branch
      expect(github.calls).toEqual(['findOpenPr', 'commitFiles', 'openPullRequest']);
      expect(github.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'main', resetToBase: true });
      expect(github.openedPrs[0]).toMatchObject({ head: 'devdigest/ci', base: 'main', title: 'Add DevDigest CI review' });
      // the PR body reminds the maintainer of the secret and the required check
      expect(github.openedPrs[0]!.body).toContain('OPENROUTER_API_KEY');
      // the commit contains every preview file, in the preview order
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      expect(github.committed[0]!.files.map((f) => f.path)).toEqual(files.map((f) => f.path));
      // the installation record points at the setup PR
      expect(result.pr_url).toBe('https://github.com/mock/mock/pull/1');
      expect(result.installation).toMatchObject({
        agent_id: 'agent-1',
        repo: 'acme/widgets',
        target_type: 'gha',
        status: 'pr_open',
        manifest_version: 3,
        setup_pr_number: 1,
        ci_file_version: expect.stringMatching(/^[a-f0-9]{12}$/),
      });
      expect(CiExport.safeParse(result).success).toBe(true);
      // the export is logged without file contents
      expect(logger.info).toHaveBeenCalledWith('ci.export', {
        agent_id: 'agent-1',
        repo: 'acme/widgets',
        target: 'gha',
        action: 'open_pr',
        file_count: 7,
        outcome: 'pr_opened',
      });
    });

    it('commits every runner file with exactly the bytes of the build (CI-AC5)', async () => {
      await service.install(WS, AGENT.id, input());
      const runner = committedRunner(github);
      // one committed file per built file, each with its own content (no shared or empty blob)
      expect(Object.keys(runner)).toEqual(['.devdigest/runner/index.js', '.devdigest/runner/300.index.js']);
      expect(Buffer.from(runner['.devdigest/runner/index.js']!, 'utf-8').equals(RUNNER_INDEX)).toBe(true);
      expect(Buffer.from(runner['.devdigest/runner/300.index.js']!, 'utf-8').equals(RUNNER_CHUNK)).toBe(true);
    });

    it('refuses a runner file that is not UTF-8 text instead of committing altered bytes', async () => {
      bundle.result = { ok: true, files: [{ path: 'index.js', bytes: Buffer.from([0xff, 0xfe, 0x00, 0x80]) }] };
      // the GitHub commit carries text, so bytes that do not round-trip are refused before any call
      await expect(service.install(WS, AGENT.id, input())).rejects.toMatchObject({ code: 'runner_bundle_invalid', statusCode: 409 });
      expect(github.calls).toEqual([]);
      expect(store.upserts).toHaveLength(0);
    });

    it('adds a commit to the open PR on update and keeps the manifest path after a rename (CI-AC24)', async () => {
      await service.install(WS, AGENT.id, input());
      agents.agent = { ...AGENT, name: 'Renamed Agent', version: 4 };
      await service.install(WS, AGENT.id, input());

      // two commits, still one PR; the second does not reset the branch
      expect(github.committed).toHaveLength(2);
      expect(github.openedPrs).toHaveLength(1);
      expect(github.committed[1]).toMatchObject({ resetToBase: false, message: 'Update DevDigest CI review (Renamed Agent)' });
      // the stored manifest path is reused, so the rename leaves one manifest
      expect(github.committed[1]!.files[0]!.path).toBe('.devdigest/agents/security-agent.yaml');
      expect(store.upserts[1]).toMatchObject({ manifest_version: 4, manifest_path: '.devdigest/agents/security-agent.yaml' });
    });

    it('resets devdigest/ci and opens a new PR when the previous one is no longer open (CI-AC24)', async () => {
      await service.install(WS, AGENT.id, input());
      // the setup PR was merged/closed: GitHub no longer reports an open PR for the branch
      vi.spyOn(github, 'findOpenPr').mockResolvedValue(null);
      await service.install(WS, AGENT.id, input());

      // the branch is rebuilt from the default branch head and a new PR is opened
      expect(github.committed[1]).toMatchObject({ resetToBase: true });
      expect(github.openedPrs).toHaveLength(2);
    });

    it('commits and versions the edited CI file when an override is given', async () => {
      const override = 'name: Custom\non:\n  pull_request: {}\njobs: {}\n';
      const result = await service.install(WS, AGENT.id, input({ ci_file_override: override }));

      // the user's edit is what lands in the repo and in the response
      const ci = github.committed[0]!.files.find((f) => f.path === '.github/workflows/devdigest-review.yml');
      expect(ci!.contents).toBe(override);
      expect(result.files.find((f) => f.kind === 'ci_file')!.contents).toBe(override);
      expect(result.installation!.ci_file_version).toMatch(/^[a-f0-9]{12}$/);
    });
  });

  describe('one installation per repository (CI-AC7, Q1-b, Q2)', () => {
    const taken = (agentId: string, target: CiInstallation['target_type']): CiRepoInstallation => ({
      agentName: 'Style Agent',
      installation: {
        id: 'inst-0',
        agent_id: agentId,
        repo: REPO.fullName,
        target_type: target,
        status: 'active',
        manifest_path: '.devdigest/agents/style-agent.yaml',
        manifest_version: 1,
        ci_file_version: 'abcdef012345',
        setup_pr_url: null,
        setup_pr_number: null,
        update_available: false,
        runs_ingested: target === 'gha',
        installed_at: '2026-12-01T00:00:00.000Z',
        last_run: null,
      },
    });

    it("refuses another agent's repository with 409 naming the installed agent, before any GitHub call", async () => {
      store.installations = [taken('agent-2', 'gha')];
      const err = await service.install(WS, AGENT.id, input()).catch((e) => e);

      // the message names who already runs there and how
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: 'ci_repo_taken', statusCode: 409 });
      expect(err.message).toContain('"Style Agent"');
      expect(err.message).toContain('GitHub Actions');
      expect(err.details).toEqual({ agent_id: 'agent-2', agent_name: 'Style Agent', target: 'gha' });
      // nothing reached GitHub and nothing was stored
      expect(github.calls).toEqual([]);
      expect(store.upserts).toHaveLength(0);
    });

    it('refuses the same agent with another target, and the zip download too', async () => {
      store.installations = [taken(AGENT.id, 'circle')];
      // one target per repository
      await expect(service.install(WS, AGENT.id, input({ target: 'gha' }))).rejects.toMatchObject({ code: 'ci_repo_taken' });
      await expect(service.downloadZip(WS, AGENT.id, input({ action: 'zip', target: 'gha' }))).rejects.toMatchObject({
        code: 'ci_repo_taken',
      });
      expect(github.calls).toEqual([]);
      expect(store.upserts).toHaveLength(0);
    });

    it('lets the installed agent update its own installation with the same target', async () => {
      store.installations = [taken(AGENT.id, 'gha')];
      // re-exporting is an update, not a second installation
      await expect(service.install(WS, AGENT.id, input())).resolves.toMatchObject({ installation: { agent_id: AGENT.id } });
    });
  });

  describe('install failures store nothing and say why (CI-AC7)', () => {
    const expectNothingWritten = () => {
      expect(store.upserts).toHaveLength(0);
      expect(github.committed).toHaveLength(0);
      expect(github.openedPrs).toHaveLength(0);
    };

    it('invalid YAML in the CI file is rejected with a reason', async () => {
      const err = await service.install(WS, AGENT.id, input({ ci_file_override: 'a: [unclosed' })).catch((e) => e);
      // the parse error is reported, nothing is pushed
      expect(err).toMatchObject({ code: 'ci_file_invalid', statusCode: 422 });
      expect(err.message).toMatch(/YAML/);
      expectNothingWritten();
    });

    it('a CLI script failing the shell syntax check is rejected with the checker reason', async () => {
      const failing: ShellSyntaxCheck = { check: async () => ({ valid: false, reason: 'line 3: unexpected EOF' }) };
      // bash -n output is shown to the user
      await expect(serviceWith({ shellCheck: failing }).install(WS, AGENT.id, input({ target: 'cli' }))).rejects.toMatchObject({
        code: 'ci_file_invalid',
        message: expect.stringContaining('unexpected EOF'),
      });
      expectNothingWritten();
    });

    it('a missing runner bundle is rejected before any GitHub call', async () => {
      bundle.result = { ok: false, reason: 'no build output at /x' };
      // the export never ships without a runner
      await expect(service.install(WS, AGENT.id, input())).rejects.toMatchObject({ code: 'runner_bundle_missing', statusCode: 409 });
      expect(github.calls).toEqual([]);
      expectNothingWritten();
    });

    it('a GitHub error becomes a 502 naming the needed permissions and stores no installation', async () => {
      github.failWith = new Error('Resource not accessible by personal access token');
      const err = await service.install(WS, AGENT.id, input()).catch((e) => e);
      // the reason from GitHub and the permissions to check are both shown
      expect(err).toMatchObject({ code: 'github_error', statusCode: 502 });
      expect(err.message).toContain('Resource not accessible');
      expect(err.message).toMatch(/Contents, Pull requests and Workflows/);
      expect(store.upserts).toHaveLength(0);
      expect(github.openedPrs).toHaveLength(0);
    });

    it('a missing GitHub token is reported the same way', async () => {
      const noToken = serviceWith({ github: () => Promise.reject(new Error('GITHUB_TOKEN is not configured')) });
      // the container rejects when no token is stored; nothing is written
      await expect(noToken.install(WS, AGENT.id, input())).rejects.toMatchObject({
        code: 'github_error',
        message: expect.stringContaining('GITHUB_TOKEN is not configured'),
      });
      expectNothingWritten();
    });
  });

  // ------------------------------------------------------------ zip
  describe('downloadZip', () => {
    it('holds exactly the preview paths with the runner bytes, and records a manual installation (CI-AC6)', async () => {
      store.memory = [
        { id: 'm1', scope: 'repo', kind: 'convention', content: 'use params', confidence: 0.9, sources: [], updated_at: '2026-12-01T00:00:00.000Z' },
      ];
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      const { zip, fileName } = await service.downloadZip(WS, AGENT.id, input({ action: 'zip' }));
      const entries = unzipSync(zip);

      // the archive is what the preview promised, with the real runner content
      expect(Object.keys(entries).sort()).toEqual(files.map((f) => f.path).sort());
      expect(Buffer.from(entries['.devdigest/runner/index.js']!).equals(RUNNER_INDEX)).toBe(true);
      expect(fileName).toBe('devdigest-ci-security-agent.zip');
      // nothing is pushed to GitHub; the installation is manual
      expect(github.calls).toEqual([]);
      expect(store.upserts).toEqual([
        expect.objectContaining({ status: 'manual', setup_pr_url: null, setup_pr_number: null, target_type: 'gha' }),
      ]);
    });

    it('still contains memory.jsonl (empty) when there is no memory', async () => {
      const { files } = await service.preview(WS, AGENT.id, input({ action: 'preview' }));
      const { zip } = await service.downloadZip(WS, AGENT.id, input({ action: 'zip' }));
      // an empty file is a file: the zip and the preview list the same paths
      expect(Object.keys(unzipSync(zip)).sort()).toEqual(files.map((f) => f.path).sort());
      expect(unzipSync(zip)['.devdigest/memory.jsonl']).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------ runner bundle on disk
  describe('FileSystemRunnerBundle', () => {
    const build = (files: Record<string, Buffer | string>) => {
      tmp = mkdtempSync(join(tmpdir(), 'devdigest-runner-'));
      for (const [path, contents] of Object.entries(files)) {
        mkdirSync(join(tmp, ...path.split('/').slice(0, -1)), { recursive: true });
        writeFileSync(join(tmp, ...path.split('/')), contents);
      }
      return tmp;
    };

    it('reads every built file with its bytes, skipping source maps and type declarations', async () => {
      const dir = build({
        'index.js': RUNNER_INDEX,
        'chunks/310.index.js': RUNNER_CHUNK,
        'package.json': '{"type":"module"}\n',
        'index.js.map': '{}',
        'index.d.ts': 'export {};',
      });
      const loaded = await new FileSystemRunnerBundle(dir).load();
      // nested chunks keep their relative path with forward slashes
      expect(loaded.ok).toBe(true);
      expect(loaded.ok && loaded.files.map((f) => f.path)).toEqual(['chunks/310.index.js', 'index.js', 'package.json']);
      expect(loaded.ok && loaded.files.find((f) => f.path === 'index.js')!.bytes.equals(RUNNER_INDEX)).toBe(true);
    });

    it('refuses a missing build, a build without index.js, an empty file and an oversized bundle', async () => {
      // each would ship a runner that cannot run
      expect(await new FileSystemRunnerBundle(join(tmpdir(), 'devdigest-no-such-dir-xyz')).load()).toMatchObject({ ok: false });
      expect(await new FileSystemRunnerBundle(build({ 'other.js': 'x' })).load()).toMatchObject({
        ok: false,
        reason: expect.stringContaining('index.js is missing'),
      });
      rmSync(tmp, { recursive: true, force: true });
      expect(await new FileSystemRunnerBundle(build({ 'index.js': '' })).load()).toMatchObject({
        ok: false,
        reason: expect.stringContaining('empty'),
      });
      rmSync(tmp, { recursive: true, force: true });
      expect(await new FileSystemRunnerBundle(build({ 'index.js': 'x'.repeat(200) }), 100).load()).toMatchObject({
        ok: false,
        reason: expect.stringContaining('exceeds'),
      });
    });

    it('exports a bundle built on disk end to end: committed contents equal the files', async () => {
      const dir = build({ 'index.js': RUNNER_INDEX, 'package.json': '{"type":"module"}\n', 'chunks/1.js': RUNNER_CHUNK });
      await serviceWith({ runnerBundle: new FileSystemRunnerBundle(dir) }).install(WS, AGENT.id, input());
      const runner = committedRunner(github);
      // the commit carries exactly the files on disk, path for path and byte for byte
      expect(Object.keys(runner).sort()).toEqual([
        '.devdigest/runner/chunks/1.js',
        '.devdigest/runner/index.js',
        '.devdigest/runner/package.json',
      ]);
      for (const [path, contents] of Object.entries(runner)) {
        const onDisk = readFileSync(join(dir, ...path.replace('.devdigest/runner/', '').split('/')));
        expect(Buffer.from(contents, 'utf-8').equals(onDisk), path).toBe(true);
      }
    });

    // The real build output (agent-runner: `npm run build`). Skipped on a checkout where it was never built.
    it.runIf(existsSync(join(RUNNER_BUNDLE_DIR, 'index.js')))(
      'commits the built agent-runner/dist files byte for byte',
      async () => {
        await serviceWith({ runnerBundle: new FileSystemRunnerBundle(RUNNER_BUNDLE_DIR) }).install(WS, AGENT.id, input());
        const runner = committedRunner(github);
        const distFiles = (readdirSync(RUNNER_BUNDLE_DIR, { recursive: true }) as string[])
          .filter((p) => statSync(join(RUNNER_BUNDLE_DIR, p)).isFile() && !p.endsWith('.map') && !p.endsWith('.d.ts'))
          .map((p) => p.split(sep).join('/'))
          .sort();
        // every dist file is committed under .devdigest/runner/ with identical bytes, the entry point included
        expect(Object.keys(runner).sort()).toEqual(distFiles.map((p) => `.devdigest/runner/${p}`));
        expect(distFiles).toContain('index.js');
        for (const p of distFiles) {
          const onDisk = readFileSync(join(RUNNER_BUNDLE_DIR, ...p.split('/')));
          expect(onDisk.length, p).toBeGreaterThan(0);
          expect(Buffer.from(runner[`.devdigest/runner/${p}`]!, 'utf-8').equals(onDisk), p).toBe(true);
        }
      },
    );
  });
});
