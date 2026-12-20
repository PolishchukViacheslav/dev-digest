// Covers:
// - preview lists manifest, skills, memory, runner (size only) and the CI file, in that order (CI-AC3)
// - only the CI file is editable; runner files carry no contents
// - the manifest carries the agent's ci_fail_on (CI-AC23)
// - preview refuses an unknown agent, an unimported repo and a missing runner bundle
// - open_pr writes one commit on devdigest/ci and opens a PR, or reuses the open one (CI-AC5)
// - update adds a commit to the open PR, or resets devdigest/ci and opens a new one (CI-AC24)
// - invalid CI file, GitHub error and missing bundle store nothing and report a reason (CI-AC7)
// - zip holds exactly the preview paths and records a manual installation (CI-AC6)
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { parse as yamlParse } from 'yaml';
import type { CiExportInput, CiInstallation } from '@devdigest/shared';
import { CiExportService } from '../src/modules/ci/application/export.service.js';
import { AppError } from '../src/platform/errors.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import type {
  CiStore,
  CiAgentSource,
  RunnerBundleSource,
  ShellSyntaxCheck,
  CiLogger,
} from '../src/modules/ci/ports.js';

const WS = 'ws-1';
const AGENT = { id: 'agent-1', name: 'Security Agent', provider: 'openrouter', model: 'm-1', systemPrompt: 'Be careful.', ciFailOn: 'warning', version: 3 };
const REPO = { id: 'repo-1', fullName: 'acme/widgets', defaultBranch: 'main' };

// ---------------------------------------------------------------- fakes (ports only)
class FakeStore {
  installations: CiInstallation[] = [];
  upserts: Array<Parameters<CiStore['upsertInstallation']>[1]> = [];
  repo: typeof REPO | null = REPO;
  memory: Awaited<ReturnType<CiStore['memoryForExport']>> = [];

  async findRepoByFullName() {
    return this.repo;
  }
  async memoryForExport() {
    return this.memory;
  }
  async getInstallation(_ws: string, agentId: string, repo: string) {
    return this.installations.find((i) => i.agent_id === agentId && i.repo === repo) ?? null;
  }
  async upsertInstallation(_ws: string, rec: Parameters<CiStore['upsertInstallation']>[1]) {
    this.upserts.push(rec);
    const row: CiInstallation = {
      ...rec,
      id: `inst-${this.upserts.length}`,
      installed_at: '2026-12-20T10:00:00.000Z',
      update_available: false,
      runs_ingested: rec.target_type === 'gha',
      last_run: null,
    };
    this.installations = [...this.installations.filter((i) => !(i.agent_id === rec.agent_id && i.repo === rec.repo)), row];
    return row;
  }
}

class FakeAgents implements CiAgentSource {
  agent: typeof AGENT | null = AGENT;
  skills = [
    { slug: 'sql-injection', name: 'SQL injection', body: '# SQL\nUse params.' },
    { slug: 'xss', name: 'XSS', body: '# XSS\nEscape.' },
  ];
  async getAgent() {
    return this.agent;
  }
  async linkedSkills() {
    return this.skills;
  }
}

class FakeBundle implements RunnerBundleSource {
  files: Array<{ path: string; size: number }> = [
    { path: '.devdigest/runner/index.js', size: 1234 },
    { path: '.devdigest/runner/chunk.js', size: 99 },
  ];
  buffer: Buffer | null = Buffer.from('RUNNER');
  async list() {
    return this.files;
  }
  async read() {
    return this.buffer;
  }
}

const shellOk: ShellSyntaxCheck = { check: async () => ({ valid: true }) };

/** A MockGitHubClient whose commit can be made to fail, to simulate a read-only token. */
class FlakyGitHub extends MockGitHubClient {
  failWith: Error | null = null;
  override async commitFiles(...args: Parameters<MockGitHubClient['commitFiles']>) {
    if (this.failWith) throw this.failWith;
    return super.commitFiles(...args);
  }
}

const input = (over: Partial<CiExportInput> = {}): CiExportInput & { agent_id: string } => ({
  agent_id: AGENT.id,
  repo: REPO.fullName,
  target: 'gha',
  action: 'open_pr',
  post_as: 'github_review',
  triggers: ['opened', 'synchronize'],
  ci_file_override: null,
  ...over,
});

describe('CiExportService', () => {
  let store: FakeStore;
  let agents: FakeAgents;
  let bundle: FakeBundle;
  let github: FlakyGitHub;
  let logger: CiLogger & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  let service: CiExportService;

  beforeEach(() => {
    store = new FakeStore();
    agents = new FakeAgents();
    bundle = new FakeBundle();
    github = new FlakyGitHub();
    logger = { info: vi.fn(), warn: vi.fn() };
    service = new CiExportService({
      store: store as unknown as CiStore,
      agentSource: agents,
      runnerBundle: bundle,
      shellCheck: shellOk,
      github: () => github,
      logger,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------ preview
  describe('preview', () => {
    it('lists manifest, skills, memory, runner (size only) and the CI file in order (CI-AC3)', async () => {
      store.memory = [
        { id: 'm1', scope: 'repo', kind: 'convention', content: 'use params', confidence: 0.9, sources: [], updated_at: '2026-12-01T00:00:00.000Z' },
      ];
      const { files } = await service.preview(WS, { ...input(), action: 'preview' });

      // order is part of the contract: manifest, skills..., memory, runner..., ci file
      expect(files.map((f) => f.kind)).toEqual(['manifest', 'skill', 'skill', 'memory', 'runner', 'runner', 'ci_file']);
      expect(files.map((f) => f.path)).toEqual([
        '.devdigest/agents/security-agent.yaml',
        '.devdigest/skills/sql-injection.md',
        '.devdigest/skills/xss.md',
        '.devdigest/memory.jsonl',
        '.devdigest/runner/index.js',
        '.devdigest/runner/chunk.js',
        '.github/workflows/devdigest-review.yml',
      ]);

      // runner shows size only; only the CI file can be edited
      for (const f of files.filter((x) => x.kind === 'runner')) expect(f.contents).toBeNull();
      expect(files.find((f) => f.path.endsWith('index.js'))!.size_bytes).toBe(1234);
      expect(files.filter((f) => f.editable).map((f) => f.kind)).toEqual(['ci_file']);
      // every other file shows its own content, and its size matches that content
      for (const f of files.filter((x) => x.kind !== 'runner')) {
        expect(f.contents).toEqual(expect.any(String));
        expect(f.size_bytes).toBe(Buffer.byteLength(f.contents!, 'utf-8'));
      }
      // nothing is stored or pushed by a preview
      expect(store.upserts).toHaveLength(0);
      expect(github.committed).toHaveLength(0);
    });

    it("manifest carries the agent's ci_fail_on (CI-AC23)", async () => {
      const { files } = await service.preview(WS, { ...input(), action: 'preview' });
      const manifest = yamlParse(files[0]!.contents!);
      // the gate policy chosen in the studio must travel to CI
      expect(manifest).toMatchObject({ ci_fail_on: 'warning', manifest_version: 3, skills: ['sql-injection', 'xss'] });
    });

    it('refuses an unknown agent, an unimported repo and a missing runner bundle with a coded error', async () => {
      agents.agent = null;
      await expect(service.preview(WS, input())).rejects.toMatchObject({ code: 'agent_not_found', statusCode: 404 });
      agents.agent = AGENT;

      store.repo = null;
      await expect(service.preview(WS, input())).rejects.toMatchObject({ code: 'repo_not_found', statusCode: 404 });
      store.repo = REPO;

      bundle.files = [];
      await expect(service.preview(WS, input())).rejects.toMatchObject({ code: 'runner_bundle_missing', statusCode: 409 });
    });
  });

  // ------------------------------------------------------------ install
  describe('install open_pr', () => {
    it('writes one commit on devdigest/ci from the default branch and opens a PR, storing a pr_open installation (CI-AC5)', async () => {
      const result = await service.install(WS, input());

      // exactly one commit and one PR for a fresh installation
      expect(github.committed).toHaveLength(1);
      expect(github.openedPrs).toHaveLength(1);
      expect(github.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'main', resetToBase: true });
      expect(github.openedPrs[0]).toMatchObject({ head: 'devdigest/ci', base: 'main' });
      // the commit contains the whole bundle
      const paths = github.committed[0]!.files.map((f) => f.path);
      expect(paths).toEqual(
        expect.arrayContaining([
          '.devdigest/agents/security-agent.yaml',
          '.devdigest/skills/xss.md',
          '.devdigest/memory.jsonl',
          '.devdigest/runner/index.js',
          '.github/workflows/devdigest-review.yml',
        ]),
      );
      // the installation record points at the setup PR
      expect(result.pr_url).toEqual(expect.stringContaining('/pull/'));
      expect(result.installation).toMatchObject({
        agent_id: 'agent-1',
        repo: 'acme/widgets',
        target_type: 'gha',
        status: 'pr_open',
        manifest_version: 3,
        ci_file_version: expect.stringMatching(/^[a-f0-9]{12}$/),
      });
    });

    it('adds a commit to the open PR on update instead of opening another (CI-AC24)', async () => {
      await service.install(WS, input());
      agents.agent = { ...AGENT, version: 4 };
      await service.install(WS, input());

      // two commits, still one PR; the second does not reset the branch
      expect(github.committed).toHaveLength(2);
      expect(github.openedPrs).toHaveLength(1);
      expect(github.committed[1]!.resetToBase).toBe(false);
      expect(store.installations).toHaveLength(1);
      expect(store.installations[0]!.manifest_version).toBe(4);
    });

    it('resets devdigest/ci and opens a new PR when the previous one is no longer open (CI-AC24)', async () => {
      await service.install(WS, input());
      // the setup PR was merged/closed: GitHub no longer reports an open PR for the branch
      vi.spyOn(github, 'findOpenPr').mockResolvedValue(null);
      await service.install(WS, input());

      expect(github.committed[1]).toMatchObject({ resetToBase: true });
      expect(github.openedPrs).toHaveLength(2);
    });

    it('commits and versions the edited CI file when an override is given', async () => {
      const override = 'name: Custom\non:\n  pull_request: {}\njobs: {}\n';
      const result = await service.install(WS, input({ ci_file_override: override }));

      // the user's edit is what lands in the repo
      const ci = github.committed[0]!.files.find((f) => f.path === '.github/workflows/devdigest-review.yml');
      expect(ci!.contents).toBe(override);
      expect(result.installation!.ci_file_version).toMatch(/^[a-f0-9]{12}$/);
    });

    // TODO: suspected bug — every runner file is committed with the SAME contents
    // (`runnerBundle.read().toString('base64')`, i.e. the whole bundle base64-encoded as text),
    // and FileSystemRunnerBundle.read() returns an empty Buffer. Per-file contents are not asserted.

    // TODO: contract unclear — skipping assertion. CiExportService.repoIsTaken() re-queries the same
    // (agent, repo) key as the guard above it, so "repo taken by another agent" (CI-AC7) can never
    // trigger through the CiStore port. Covered at DB level by the unique (workspace, repo) index in ci-store.it.test.ts.
    it.todo('refuses a repository already served by another agent or target with ci_repo_taken');
  });

  describe('install failures store nothing and say why (CI-AC7)', () => {
    const expectNothingWritten = () => {
      expect(store.upserts).toHaveLength(0);
      expect(github.committed).toHaveLength(0);
      expect(github.openedPrs).toHaveLength(0);
    };

    it('invalid YAML in the CI file is rejected with a reason', async () => {
      const err = await service.install(WS, input({ ci_file_override: 'a: [unclosed' })).catch((e) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: 'ci_file_invalid', statusCode: 422 });
      expect(err.message).toMatch(/YAML/);
      expectNothingWritten();
    });

    it('a CLI script failing the shell syntax check is rejected with the checker reason', async () => {
      const failing: ShellSyntaxCheck = { check: async () => ({ valid: false, reason: 'line 3: unexpected EOF' }) };
      const svc = new CiExportService({
        store: store as unknown as CiStore,
        agentSource: agents,
        runnerBundle: bundle,
        shellCheck: failing,
        github: () => github,
        logger,
      });
      await expect(svc.install(WS, input({ target: 'cli' }))).rejects.toMatchObject({
        code: 'ci_file_invalid',
        message: expect.stringContaining('unexpected EOF'),
      });
      expectNothingWritten();
    });

    it('a missing runner bundle is rejected before any GitHub call', async () => {
      bundle.buffer = null;
      await expect(service.install(WS, input())).rejects.toMatchObject({ code: 'runner_bundle_missing', statusCode: 409 });
      expectNothingWritten();
    });

    it('a GitHub error becomes a 502 naming the needed permissions and stores no installation', async () => {
      github.failWith = new Error('Resource not accessible by personal access token');
      const err = await service.install(WS, input()).catch((e) => e);
      expect(err).toMatchObject({ code: 'github_error', statusCode: 502 });
      // the reason from GitHub and the permissions to check are both shown
      expect(err.message).toContain('Resource not accessible');
      expect(err.message).toMatch(/Contents/);
      expect(store.upserts).toHaveLength(0);
      expect(github.openedPrs).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------ zip
  describe('downloadZip', () => {
    it('holds exactly the preview paths and records a manual installation (CI-AC6)', async () => {
      store.memory = [
        { id: 'm1', scope: 'repo', kind: 'convention', content: 'use params', confidence: 0.9, sources: [], updated_at: '2026-12-01T00:00:00.000Z' },
      ];
      const { files } = await service.preview(WS, { ...input(), action: 'preview' });
      const zip = await service.downloadZip(WS, input({ action: 'zip' }));

      // the archive is what the preview promised
      expect(Object.keys(unzipSync(zip)).sort()).toEqual(files.map((f) => f.path).sort());
      // nothing is pushed to GitHub; the installation is manual
      expect(github.committed).toHaveLength(0);
      expect(store.upserts).toHaveLength(1);
      expect(store.upserts[0]).toMatchObject({ status: 'manual', setup_pr_url: null, setup_pr_number: null, target_type: 'gha' });
    });

    // The preview promises memory.jsonl even when there is no memory (empty file, CI-AC15).
    // TODO: suspected bug — downloadZip skips files whose contents are '' (`else if (file.contents)`),
    // so with no memory entries the archive silently lacks .devdigest/memory.jsonl while the preview lists it.
    it.fails('still contains memory.jsonl (empty) when there is no memory', async () => {
      const { files } = await service.preview(WS, { ...input(), action: 'preview' });
      const zip = await service.downloadZip(WS, input({ action: 'zip' }));
      expect(Object.keys(unzipSync(zip)).sort()).toEqual(files.map((f) => f.path).sort());
    });
  });
});
