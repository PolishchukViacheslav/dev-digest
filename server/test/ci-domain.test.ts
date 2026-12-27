// Covers:
// - workflow (GHA): pull_request only, exact permissions, fork skip, base-sha checkout without credentials (CI-AC9, CI-AC11)
// - workflow (GHA): every uses: is actions/* pinned to 40 hex, timeout <= 15, secret only in env, no PR text in run: (CI-AC10)
// - DEVDIGEST_POST_AS and the pull_request types follow the wizard choices (CI-AC4)
// - CircleCI / Jenkins / CLI files: runner only, no secret literal, PR number validated, non-PR builds skipped, artifact kept (CI-AC38)
// - Jenkins: fork PRs skipped before credentials are bound; .devdigest/ restored from origin/$CHANGE_TARGET before the
//   runner (real git checkout: the PR's own runner never runs); missing target fails closed; header states the trust model
// - CircleCI is a standalone 2.1 config and Jenkins a declarative pipeline; their shell steps and the CLI script run
//   under bash with a stub runner: PR_NUMBER exported, head SHA read from the shell, bad PR numbers refused (CI-AC38)
// - each CI target writes to its own CI file path (CI-AC37)
// - AgentManifest has exactly one definition, in the shared contract (CI-AC8)
// - manifest: built from the agent, validated, YAML round-trips, skill slugs deduplicated and never paths;
//   provider always openrouter and the model an OpenRouter id, whatever the agent's studio provider (CI-AC39)
// - agent slug and manifest path rules
// - memory.jsonl: one CiMemoryEntry per line, newest first, <= 200 lines, <= 256 KB, empty file for no entries (CI-AC15)
// - a repository that is not private never receives global entries learned in other repositories (or of unknown origin)
// - verifyArtifact rejects version 1, schema, ci system, repo id, fork, PR, SHA, run id and repository mismatches (CI-AC17),
//   and numbers no run produces: Infinity (1e400), negatives, fractions and values above the sane maximums
// - ingest record: source ci, agent name, head SHA, manifest version, model, provider, runner and dependency versions,
//   Actions link, PR number, status, cost, tokens, duration; the trace validates against RunTrace (CI-AC18, CI-AC36);
//   counts and status come from the findings list, never from the artifact's own count fields
// - CI file validation rejects empty, oversized and malformed files with a reason (CI-AC7)
// - zip helpers: round-trip, missing result file, size cap
// - installation helpers: ci file version is a stable 12-hex hash, update-available and runs-ingested rules,
//   PR number from a PR URL, setup-PR state to installation status (merged → active, closed → pr_closed)
import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as yamlParse } from 'yaml';
import { unzipSync, strFromU8 } from 'fflate';
import {
  AgentManifest,
  CiMemoryEntry,
  CiResultArtifact,
  CiSlug,
  RunTrace,
  type WorkflowRunMeta,
} from '@devdigest/shared';
import {
  generateGhaWorkflow,
  generateCircleCiConfig,
  generateJenkinsfile,
  generateCliScript,
  generateCiFile,
} from '../src/modules/ci/domain/ci-files.js';
import { verifyArtifact } from '../src/modules/ci/domain/artifact-check.js';
import { buildManifest, manifestToYaml, manifestPath, openRouterModelId } from '../src/modules/ci/domain/manifest.js';
import { agentSlug, assignSkillSlugs, deduplicateSlugs } from '../src/modules/ci/domain/slug.js';
import { memoryToJsonl, estimateMemoryBytes } from '../src/modules/ci/domain/memory-export.js';
import { buildIngestRecord } from '../src/modules/ci/domain/ingest-record.js';
import { validateCiFile } from '../src/modules/ci/domain/ci-file-check.js';
import { createZip, extractArtifactFromZip } from '../src/modules/ci/domain/zip.js';
import {
  ciFileVersion,
  isUpdateAvailable,
  areRunsIngested,
  prNumberFromUrl,
  statusFromSetupPr,
} from '../src/modules/ci/domain/installation.js';
import {
  GHA_WORKFLOW_PATH,
  CIRCLE_CONFIG_PATH,
  JENKINS_PATH,
  CLI_SCRIPT_PATH,
  MEMORY_LINES_MAX,
  MEMORY_BYTES_MAX,
  RESULT_FILE,
  PR_TITLE_MAX,
} from '../src/modules/ci/constants.js';

const SHA = 'a'.repeat(40);
const CONFIG_SHA = 'b'.repeat(40);
const REPO = 'acme/widgets';

// ---------------------------------------------------------------- fixtures
const gha = (over: Partial<Parameters<typeof generateGhaWorkflow>[0]> = {}) =>
  generateGhaWorkflow({ triggers: ['opened', 'synchronize'], postAs: 'github_review', ...over });

function artifactFixture(): CiResultArtifact {
  return {
    schema_version: 2,
    provenance: {
      ci_system: 'gha',
      repository_id: 42,
      repository: REPO,
      pr_number: 7,
      head_sha: SHA,
      config_sha: CONFIG_SHA,
      run_id: 9001,
      run_attempt: 1,
      agent: 'Security Agent',
      manifest_version: 3,
      skills: ['sql-injection'],
      model: 'm-1',
      provider: 'openrouter',
      runner_version: '1.2.3',
      dependencies: { reviewer_core: '0.4.0', node: '22.1.0' },
    },
    outcome: {
      status: 'succeeded',
      error_kind: null,
      posted_as: 'github_review',
      verdict: 'request_changes',
      fail_on: 'critical',
      gate_triggered: true,
      blockers: 1,
      findings_count: 2,
      critical: 1,
      warning: 1,
      suggestion: 0,
      findings: [
        { severity: 'CRITICAL', category: 'security', title: 'SQL injection', file: 'a.ts', start_line: 3, end_line: 4 },
        { severity: 'WARNING', category: 'bug', title: 'Null deref', file: 'b.ts', start_line: null, end_line: null },
      ],
      grounding: { kept: 2, dropped: 1 },
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.02,
      duration_ms: 4000,
      memory_pulled: [{ id: 'm1', scope: 'repo', kind: 'convention', text: 'use parameters' }],
      log: [{ t: '2026-12-20T10:00:00.000Z', kind: 'info', msg: 'start' }],
    },
  };
}

function runFixture(over: Partial<WorkflowRunMeta> = {}): WorkflowRunMeta {
  return {
    id: 9001,
    run_attempt: 1,
    head_sha: SHA,
    event: 'pull_request',
    path: '.github/workflows/devdigest-review.yml',
    conclusion: 'success',
    repository_id: 42,
    head_repository_id: 42,
    pull_requests: [{ number: 7 }],
    html_url: 'https://github.com/acme/widgets/actions/runs/9001',
    run_started_at: '2026-12-20T10:00:00.000Z',
    display_title: 'Fix the thing',
    ...over,
  };
}

const verify = (artifact: unknown, run: WorkflowRunMeta = runFixture(), repo = REPO) =>
  verifyArtifact(typeof artifact === 'string' ? artifact : JSON.stringify(artifact), run, repo);

function memoryEntry(i: number, over: Partial<CiMemoryEntry> = {}): CiMemoryEntry {
  // Distinct, deterministic timestamps: entry i is i minutes after the seed.
  const minute = String(i % 60).padStart(2, '0');
  const hour = String(Math.floor(i / 60) % 24).padStart(2, '0');
  return {
    id: `mem-${i}`,
    scope: i % 2 === 0 ? 'repo' : 'global',
    kind: 'convention',
    content: `entry ${i}`,
    confidence: 0.8,
    sources: [{ pr: 1, context: 'ctx' }],
    updated_at: `2026-12-01T${hour}:${minute}:00.000Z`,
    ...over,
  };
}

// ---------------------------------------------------------------- GHA workflow
describe('generateGhaWorkflow', () => {
  it('triggers on pull_request only, with exact permissions and a fork skip (CI-AC9)', () => {
    const doc = yamlParse(gha()) as Record<string, any>;

    // the workflow must run for pull_request and nothing else (no push, no pull_request_target)
    expect(Object.keys(doc.on)).toEqual(['pull_request']);
    expect(gha()).not.toMatch(/pull_request_target/);
    // permissions are exactly contents:read + pull-requests:write
    expect(doc.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    // runs from forks must be skipped
    expect(doc.jobs.review.if).toBe('github.event.pull_request.head.repo.full_name == github.repository');
  });

  it('pull_request types and DEVDIGEST_POST_AS follow the wizard choices (CI-AC4)', () => {
    const doc = yamlParse(gha({ triggers: ['opened', 'reopened'], postAs: 'pr_comment' })) as any;
    // chosen triggers become the pull_request types, in order
    expect(doc.on.pull_request.types).toEqual(['opened', 'reopened']);

    const runStep = doc.jobs.review.steps.find((s: any) => s.name === 'Run DevDigest Review');
    // the post-as choice reaches the runner through its env
    expect(runStep.env.DEVDIGEST_POST_AS).toBe('pr_comment');
    expect(runStep.env.DEVDIGEST_CI_SYSTEM).toBe('gha');
    for (const postAs of ['github_review', 'pr_comment', 'none'] as const) {
      expect(gha({ postAs })).toContain(`DEVDIGEST_POST_AS: ${postAs}`);
    }
  });

  it('every uses: is an actions/* action pinned to 40 hex; timeout <= 15; secret only in env; no PR text in run: (CI-AC10)', () => {
    const text = gha();
    const doc = yamlParse(text) as any;
    const steps = doc.jobs.review.steps as Array<Record<string, any>>;

    // third-party actions are forbidden and every action is pinned to a full commit SHA
    const uses = steps.filter((s) => s.uses).map((s) => s.uses as string);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^actions\/[a-z-]+@[a-f0-9]{40}$/);

    // the job must be bounded
    expect(doc.jobs.review['timeout-minutes']).toBeLessThanOrEqual(15);

    // the API key secret may only be referenced inside an env: mapping
    const secretLines = text.split('\n').filter((l) => l.includes('secrets.'));
    expect(secretLines).toHaveLength(1);
    expect(secretLines[0]).toMatch(/^\s+OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}$/);
    const runStep = steps.find((s) => s.name === 'Run DevDigest Review');
    expect(Object.keys(runStep!.env)).toContain('OPENROUTER_API_KEY');

    // attacker-controlled PR text must never be interpolated into a shell script
    for (const s of steps) {
      if (typeof s.run === 'string') {
        expect(s.run).not.toMatch(/\$\{\{/);
        expect(s.run).not.toMatch(/pull_request\.(title|body|head\.ref)/);
      }
    }
  });

  it('checks out the base sha without credentials and skips without a runner (CI-AC11)', () => {
    const doc = yamlParse(gha()) as any;
    const steps = doc.jobs.review.steps as Array<Record<string, any>>;

    const checkout = steps.find((s) => typeof s.uses === 'string' && s.uses.startsWith('actions/checkout@'));
    // the PR's own code/config must not be the checked-out tree, and the token must not persist
    expect(checkout!.with.ref).toBe('${{ github.event.pull_request.base.sha }}');
    expect(checkout!.with['persist-credentials']).toBe(false);

    // steps that need the runner are gated on the presence check; a missing runner is a notice, not a failure
    const check = steps.find((s) => s.id === 'check-runner')!;
    expect(check.run).toContain('.devdigest/runner/index.js');
    expect(check.run).toContain('::notice::');
    for (const name of ['Setup Node.js', 'Run DevDigest Review']) {
      const step = steps.find((s) => s.name === name);
      expect(step!.if).toBe("steps.check-runner.outputs.present == 'true'");
    }
    // the bundled runner (not an npm install) is what runs
    expect(steps.find((s) => s.name === 'Run DevDigest Review')!.run).toBe('node .devdigest/runner/index.js');
  });

  it('uploads the result artifact even when the review fails, and names the required check (CI-AC16)', () => {
    const doc = yamlParse(gha()) as any;
    const steps = doc.jobs.review.steps as Array<Record<string, any>>;

    // the job name is what branch protection lists as the required status check
    expect(doc.jobs.review.name).toBe('DevDigest Review');

    // a failing review (Fail CI on) must still publish the result for the studio to ingest
    const upload = steps.find((s) => s.name === 'Upload artifact')!;
    expect(upload.if).toBe("always() && steps.check-runner.outputs.present == 'true'");
    expect(upload.with.name).toBe('devdigest-result');
    expect(upload.with.path).toBe('devdigest-result.json');
  });
});

// ---------------------------------------------------------------- other targets
describe('non-GHA CI files (CI-AC38)', () => {
  const input = { postAs: 'github_review' as const, repo: REPO };
  const files = {
    circle: generateCircleCiConfig(input),
    jenkins: generateJenkinsfile(input),
    cli: generateCliScript(input),
  };
  const HEAD = 'c'.repeat(40);
  const SECRETS = { OPENROUTER_API_KEY: 'test-key', GITHUB_TOKEN: 'test-token' };

  // A throwaway checkout with a stub runner (prints the environment it got, exits with STUB_EXIT) and a stub
  // `git` (prints HEAD), so the generated shell runs for real without network or a repository.
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });
  const run = (script: string, env: Record<string, string>, args: string[] = []) => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), 'devdigest-ci-files-'));
    mkdirSync(join(dir, '.devdigest', 'runner'), { recursive: true });
    mkdirSync(join(dir, 'bin'));
    writeFileSync(
      join(dir, '.devdigest', 'runner', 'index.js'),
      'const e = process.env;\n' +
        'console.log(JSON.stringify({ pr: e.PR_NUMBER, repo: e.GITHUB_REPOSITORY, sha: e.PR_HEAD_SHA, ci: e.DEVDIGEST_CI_SYSTEM, post: e.DEVDIGEST_POST_AS }));\n' +
        'process.exit(Number(e.STUB_EXIT || 0));\n',
    );
    writeFileSync(join(dir, 'bin', 'git'), `#!/bin/sh\necho ${HEAD}\n`, { mode: 0o755 });
    const file = join(dir, '.devdigest', 'run-review.sh');
    writeFileSync(file, script, { mode: 0o755 });
    const res = spawnSync('bash', [file, ...args], {
      cwd: dir,
      env: { PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`, TMPDIR: dir, ...env },
      encoding: 'utf-8',
    });
    const last = res.stdout.trim().split('\n').pop() ?? '';
    return { status: res.status, stdout: res.stdout, stderr: res.stderr, runner: last.startsWith('{') ? JSON.parse(last) : null };
  };

  it('run only the bundled runner and embed no secret literal or PR text', () => {
    for (const [target, text] of Object.entries(files)) {
      // each target executes the committed bundle
      expect(text, target).toContain('node .devdigest/runner/index.js');
      // no real-looking credentials in a generated file
      expect(text, target).not.toMatch(/sk-or-[A-Za-z0-9]/);
      expect(text, target).not.toMatch(/gh[ps]_[A-Za-z0-9]{20,}/);
      // PR title, body and branch names (attacker-controlled) are never read by the generated shell
      expect(text, target).not.toMatch(/CHANGE_TITLE|CHANGE_BRANCH|CIRCLE_BRANCH|pull_request\.(title|body|head\.ref)/);
      // the target repository is passed to the runner through GITHUB_REPOSITORY
      expect(text, target).toContain('GITHUB_REPOSITORY');
      expect(text, target).toContain(REPO);
    }
    // CircleCI and the CLI run the PR's checked-out .devdigest/, so the file must say that base isolation is GHA-only
    expect(files.circle).toMatch(/base-commit isolation/);
    expect(files.cli).toMatch(/base-commit isolation/);
    // Jenkins restores .devdigest/ from the target branch and says so
    expect(files.jenkins).toMatch(/restored from the target branch/);
  });

  describe('CircleCI', () => {
    const doc = yamlParse(files.circle) as any;
    const steps = doc.jobs['devdigest-review'].steps as any[];
    const review = steps.find((s) => s.run?.name === 'DevDigest Review').run;
    const result = steps.find((s) => s.run?.name === 'DevDigest Review result').run;

    it('is a standalone 2.1 config with the job, a workflow running it and the artifact kept', () => {
      // a whole .circleci/config.yml: version, jobs and workflows
      expect(doc.version).toBe(2.1);
      expect(doc.jobs['devdigest-review'].docker[0].image).toMatch(/^cimg\/node:22/);
      expect(Object.values(doc.workflows as Record<string, { jobs: string[] }>).some((w) => w.jobs.includes('devdigest-review'))).toBe(true);
      // the result file is stored before the runner's exit code decides the job
      const order = steps.map((s) => (typeof s === 'string' ? s : s.run ? s.run.name : Object.keys(s)[0]));
      expect(order).toEqual(['checkout', 'DevDigest Review', 'store_artifacts', 'DevDigest Review result']);
      expect(steps[2].store_artifacts.path).toBe(RESULT_FILE);
      // the review env names the system and posting mode; secrets come from the project settings
      expect(review.environment).toEqual({ GITHUB_REPOSITORY: REPO, DEVDIGEST_CI_SYSTEM: 'circle', DEVDIGEST_POST_AS: 'github_review' });
    });

    it('exports PR_NUMBER from CIRCLE_PULL_REQUEST and reads the head SHA from CIRCLE_SHA1 at run time', () => {
      const out = run(review.command, { ...review.environment, ...SECRETS, CIRCLE_PULL_REQUEST: `https://github.com/${REPO}/pull/12`, CIRCLE_SHA1: HEAD });
      // the runner gets the PR number and head SHA from the shell, as environment variables
      expect(out.status).toBe(0);
      expect(out.runner).toEqual({ pr: '12', repo: REPO, sha: HEAD, ci: 'circle', post: 'github_review' });
    });

    it("keeps the runner's exit code as the job result after the artifact step", () => {
      const reviewed = run(`${review.command}\ncat "$TMPDIR/devdigest-exit-code"\n`, {
        ...review.environment,
        ...SECRETS,
        CIRCLE_PULL_REQUEST: `https://github.com/${REPO}/pull/12`,
        CIRCLE_SHA1: HEAD,
        STUB_EXIT: '1',
      });
      // the review step itself succeeds (so store_artifacts runs) and records the runner's code
      expect(reviewed.status).toBe(0);
      expect(reviewed.stdout.trim().endsWith('1')).toBe(true);
      // the result step turns the recorded code back into the job result
      const recorded = spawnSync('bash', ['-c', result.command], {
        env: { PATH: process.env.PATH ?? '', TMPDIR: dir },
        encoding: 'utf-8',
      });
      expect(recorded.status).toBe(1);
    });

    it('skips non-PR builds and refuses a PR number that is not a positive integer', () => {
      const notPr = run(review.command, { ...review.environment, ...SECRETS });
      // a branch build is not reviewed and does not fail
      expect(notPr.status).toBe(0);
      expect(notPr.runner).toBeNull();
      expect(notPr.stdout).toContain('skipping DevDigest Review');
      const forged = run(review.command, { ...review.environment, ...SECRETS, CIRCLE_PULL_REQUEST: `https://github.com/${REPO}/pull/12;id`, CIRCLE_SHA1: HEAD });
      // a malformed PR number stops before the runner
      expect(forged.status).toBe(2);
      expect(forged.runner).toBeNull();
    });
  });

  describe('Jenkins', () => {
    const shBody = /sh '''([\s\S]*?)'''/.exec(files.jenkins)![1]!;
    const stageEnv = Object.fromEntries(
      [...files.jenkins.matchAll(/^\s+([A-Z_]+) = '([^']*)'$/gm)].map((m) => [m[1]!, m[2]!]),
    );
    /** The header comment as one line of prose. */
    const header = files.jenkins.slice(0, files.jenkins.indexOf('\npipeline {')).replace(/\n\/\/ ?/g, ' ');
    const stubRunner = (which: string) =>
      'const e = process.env;\n' +
      `console.log(JSON.stringify({ which: '${which}', pr: e.PR_NUMBER, repo: e.GITHUB_REPOSITORY, sha: e.PR_HEAD_SHA, ci: e.DEVDIGEST_CI_SYSTEM, post: e.DEVDIGEST_POST_AS }));\n` +
      'process.exit(Number(e.STUB_EXIT || 0));\n';

    /**
     * A real Multibranch-like checkout: `main` on origin holds the base .devdigest/ (runner reporting "base");
     * the checked-out PR head replaces that runner with one reporting "pr" and adds a file of its own. The
     * remote-tracking ref of main is removed, so the stage has to fetch the target branch itself.
     */
    const runJenkins = (env: Record<string, string>, opts: { baseRunner?: boolean; withOrigin?: boolean } = {}) => {
      if (dir) rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(join(tmpdir(), 'devdigest-jenkins-'));
      const gitEnv = {
        PATH: process.env.PATH ?? '',
        HOME: dir,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.com',
      };
      const git = (cwd: string, ...args: string[]) =>
        execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf-8' }).trim();
      const origin = join(dir, 'origin.git');
      const work = join(dir, 'work');
      git(dir, 'init', '-q', '--bare', origin);
      git(dir, 'init', '-q', work);
      git(work, 'checkout', '-q', '-b', 'main');
      writeFileSync(join(work, 'README.md'), 'base\n');
      if (opts.baseRunner !== false) {
        mkdirSync(join(work, '.devdigest', 'runner'), { recursive: true });
        writeFileSync(join(work, '.devdigest', 'runner', 'index.js'), stubRunner('base'));
      }
      git(work, 'add', '-A');
      git(work, 'commit', '-q', '-m', 'base');
      git(work, 'remote', 'add', 'origin', origin);
      git(work, 'push', '-q', 'origin', 'main');
      git(work, 'checkout', '-q', '-b', 'pr-12');
      mkdirSync(join(work, '.devdigest', 'runner'), { recursive: true });
      writeFileSync(join(work, '.devdigest', 'runner', 'index.js'), stubRunner('pr'));
      writeFileSync(join(work, '.devdigest', 'pr-only.txt'), 'planted by the PR\n');
      git(work, 'add', '-A');
      git(work, 'commit', '-q', '-m', 'pr');
      const head = git(work, 'rev-parse', 'HEAD');
      git(work, 'update-ref', '-d', 'refs/remotes/origin/main');
      if (opts.withOrigin === false) git(work, 'remote', 'remove', 'origin');

      const file = join(dir, 'stage.sh');
      writeFileSync(file, shBody, { mode: 0o755 });
      const res = spawnSync('bash', [file], { cwd: work, env: { ...gitEnv, TMPDIR: dir, ...env }, encoding: 'utf-8' });
      const last = res.stdout.trim().split('\n').pop() ?? '';
      return {
        status: res.status,
        stdout: res.stdout,
        stderr: res.stderr,
        runner: last.startsWith('{') ? JSON.parse(last) : null,
        head,
        work,
      };
    };
    const prEnv = { ...stageEnv, ...SECRETS, CHANGE_ID: '12', CHANGE_TARGET: 'main' };

    it('is a declarative pipeline that runs the review stage on same-repository pull requests only, with credentials', () => {
      // a whole Jenkinsfile: pipeline { agent, options, stages { stage } }
      expect(files.jenkins).toMatch(/^pipeline \{$/m);
      expect(files.jenkins).toMatch(/agent any/);
      expect(files.jenkins).toMatch(/timeout\(time: 15, unit: 'MINUTES'\)/);
      expect(files.jenkins).toMatch(/stages \{\s+stage\('DevDigest Review'\) \{/);
      expect(files.jenkins.split('{').length).toBe(files.jenkins.split('}').length);
      // non-PR builds and fork PRs skip the stage, decided before the agent and the credentials
      expect(files.jenkins).toMatch(
        /when \{\s+beforeAgent true\s+allOf \{\s+changeRequest\(\)\s+expression \{ env\.CHANGE_FORK == null \}\s+\}\s+\}/,
      );
      expect(files.jenkins.indexOf('when {')).toBeLessThan(files.jenkins.indexOf('environment {'));
      // secrets come from the Jenkins credential store
      expect(files.jenkins).toContain("OPENROUTER_API_KEY = credentials('OPENROUTER_API_KEY')");
      expect(files.jenkins).toContain("GITHUB_TOKEN = credentials('GITHUB_TOKEN')");
      // the result file is archived even when the stage fails
      expect(files.jenkins).toMatch(/post \{\s+always \{\s+archiveArtifacts artifacts: 'devdigest-result\.json', allowEmptyArchive: true/);
      expect(stageEnv).toEqual({ GITHUB_REPOSITORY: REPO, DEVDIGEST_CI_SYSTEM: 'jenkins', DEVDIGEST_POST_AS: 'github_review' });
    });

    it('says in its header who runs with the credentials and where .devdigest/ comes from', () => {
      // fork PRs are skipped; same-repository PRs run their own code with the credentials bound
      expect(header).toMatch(/pull requests from forks are skipped/i);
      expect(header).toMatch(/Pull requests from branches of this repository DO run with OPENROUTER_API_KEY and GITHUB_TOKEN bound/);
      expect(header).toMatch(/\.devdigest\/ \(runner, manifest, skills, memory\) is restored from the target branch \(origin\/\$CHANGE_TARGET\)/);
    });

    it("reviews with the target branch's .devdigest/, never the PR's own runner, and keeps the exit code", () => {
      const out = runJenkins({ ...prEnv, STUB_EXIT: '3' });
      // the base runner ran with the PR number and the PR head commit; its exit code is the stage result
      expect(out.runner).toEqual({ which: 'base', pr: '12', repo: REPO, sha: out.head, ci: 'jenkins', post: 'github_review' });
      expect(out.status).toBe(3);
      // files the PR added under .devdigest/ are gone before the runner starts
      expect(existsSync(join(out.work, '.devdigest', 'pr-only.txt'))).toBe(false);
    });

    it('skips (exit 0) while the target branch has no runner yet, and fails closed when it cannot be read', () => {
      const setup = runJenkins(prEnv, { baseRunner: false });
      // the setup PR itself: nothing to review with yet, and the PR's own runner never runs
      expect(setup.status).toBe(0);
      expect(setup.runner).toBeNull();
      expect(setup.stdout).toContain('skipped until the setup PR is merged');
      const unreadable = runJenkins(prEnv, { withOrigin: false });
      // without the target branch the stage stops instead of running the PR's copy
      expect(unreadable.status).toBe(2);
      expect(unreadable.runner).toBeNull();
      expect(unreadable.stderr).toContain('Cannot read origin/main');
    });

    it('refuses a CHANGE_ID that is not a positive integer and a CHANGE_TARGET that is not a plain branch name', () => {
      const badPr = runJenkins({ ...prEnv, CHANGE_ID: '12 && id' });
      // validation happens in bash before the runner starts
      expect(badPr.status).toBe(2);
      expect(badPr.runner).toBeNull();
      for (const target of ['', 'main..evil', '-x', 'a b', 'main;id', '$(id)']) {
        const out = runJenkins({ ...prEnv, CHANGE_TARGET: target });
        // the target branch ends up in a git refspec, so anything but a plain ref name is refused
        expect(out.status, target).toBe(2);
        expect(out.runner, target).toBeNull();
      }
    });
  });

  describe('Generic CLI', () => {
    it('passes bash -n and refuses bad usage with exit 2 and a usage message', () => {
      // the script is valid bash
      expect(spawnSync('bash', ['-n'], { input: files.cli }).status).toBe(0);
      expect(files.cli.startsWith('#!/bin/bash\nset -euo pipefail')).toBe(true);
      for (const args of [[], ['--pr'], ['--pr', 'abc'], ['--pr', '0'], ['--pr', '-1'], ['--number', '5']]) {
        const out = run(files.cli, SECRETS, args);
        // `--pr <positive integer>` is the only accepted form
        expect(out.status, args.join(' ')).toBe(2);
        expect(out.stderr, args.join(' ')).toMatch(/Usage: \.devdigest\/run-review\.sh --pr <number>|Invalid PR number/);
        expect(out.runner).toBeNull();
      }
    });

    it('exports PR_NUMBER and runs the runner with the repository, head SHA and CI system', () => {
      const out = run(files.cli, { ...SECRETS, STUB_EXIT: '4' }, ['--pr', '42']);
      // the runner reads the PR from the environment; its exit code is the script's exit code
      expect(out.runner).toEqual({ pr: '42', repo: REPO, sha: HEAD, ci: 'cli', post: 'github_review' });
      expect(out.status).toBe(4);
      const explicit = run(files.cli, { ...SECRETS, GITHUB_REPOSITORY: 'other/repo', PR_HEAD_SHA: SHA }, ['--pr', '7']);
      // the repository and head SHA can come from the caller's environment
      expect(explicit.runner).toMatchObject({ pr: '7', repo: 'other/repo', sha: SHA });
    });

    it('fails closed without keys and refuses a malformed GITHUB_REPOSITORY', () => {
      const noKey = run(files.cli, { GITHUB_TOKEN: 't' }, ['--pr', '42']);
      // missing secrets stop the script before the runner
      expect(noKey.status).toBe(1);
      expect(noKey.stderr).toContain('OPENROUTER_API_KEY not set');
      expect(noKey.runner).toBeNull();
      const badRepo = run(files.cli, { ...SECRETS, GITHUB_REPOSITORY: 'acme/widgets;id' }, ['--pr', '42']);
      // the repository must be owner/name
      expect(badRepo.status).toBe(2);
      expect(badRepo.runner).toBeNull();
    });
  });
});

describe('generateCiFile', () => {
  it('each target uses its CI file path (CI-AC37)', () => {
    const base = { triggers: ['opened' as const], postAs: 'none' as const, repo: REPO };
    // path is a function of the target alone
    expect(generateCiFile({ ...base, target: 'gha' }).path).toBe(GHA_WORKFLOW_PATH);
    expect(generateCiFile({ ...base, target: 'circle' }).path).toBe(CIRCLE_CONFIG_PATH);
    expect(generateCiFile({ ...base, target: 'jenkins' }).path).toBe(JENKINS_PATH);
    expect(generateCiFile({ ...base, target: 'cli' }).path).toBe(CLI_SCRIPT_PATH);
    expect(GHA_WORKFLOW_PATH).toBe('.github/workflows/devdigest-review.yml');
    expect(CIRCLE_CONFIG_PATH).toBe('.circleci/config.yml');
  });
});

// ---------------------------------------------------------------- AgentManifest
describe('AgentManifest contract (CI-AC8)', () => {
  it('has exactly one definition in the repository, in the shared contract', () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    let out = '';
    try {
      out = execFileSync('git', ['grep', '-nE', 'AgentManifest = z', '--', 'agent-runner', 'server/src'], {
        cwd: repoRoot,
        encoding: 'utf-8',
      });
    } catch (err: any) {
      // git grep exits 1 when nothing matches; that would mean the definition vanished
      out = err.stdout?.toString() ?? '';
    }
    const hits = out.split('\n').filter(Boolean);
    // the schema (and its z.infer type alias) live only in the shared contract
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) expect(hit).toContain('server/src/vendor/shared/contracts/eval-ci.ts');
    expect(hits.filter((h) => h.includes('AgentManifest = z.object'))).toHaveLength(1);
  });

  it('rejects a skill slug that is a path', () => {
    const base = { name: 'a', model: 'm', system_prompt: '' };
    // slugs resolve to .devdigest/skills/<slug>.md, so path traversal must not validate
    expect(AgentManifest.safeParse({ ...base, skills: ['../evil'] }).success).toBe(false);
    expect(AgentManifest.safeParse({ ...base, skills: ['a/b'] }).success).toBe(false);
    expect(AgentManifest.safeParse({ ...base, skills: ['good-slug'] }).success).toBe(true);
  });
});

// ---------------------------------------------------------------- manifest + slug
describe('manifest', () => {
  const agent = {
    name: 'Security Agent',
    provider: 'openrouter',
    model: 'm-1',
    systemPrompt: 'Be careful.',
    skillSlugs: ['sql-injection', 'xss'],
    agentVersion: 3,
    ciFailOn: 'warning',
  };

  it('carries the agent fields and ci_fail_on, and the YAML parses back to the same manifest', () => {
    const manifest = buildManifest(agent);
    // the manifest mirrors the agent config at export time
    expect(manifest).toMatchObject({
      name: 'Security Agent',
      provider: 'openrouter',
      model: 'm-1',
      system_prompt: 'Be careful.',
      skills: ['sql-injection', 'xss'],
      ci_fail_on: 'warning',
      manifest_version: 3,
    });
    // what the studio writes, the runner must be able to read with the same schema
    const roundTrip = AgentManifest.safeParse(yamlParse(manifestToYaml(manifest)));
    expect(roundTrip.success).toBe(true);
    expect(roundTrip.success && roundTrip.data).toEqual(manifest);
    expect(manifestPath('Security Agent')).toBe('.devdigest/agents/security-agent.yaml');
  });

  it('deduplicates repeated skill slugs in order and never drops one', () => {
    const slugs = deduplicateSlugs(['a', 'a', 'b', 'a']);
    // first occurrence keeps its name; repeats get -2, -3 so the i-th slug still belongs to the i-th skill
    expect(slugs).toEqual(['a', 'a-2', 'b', 'a-3']);
    for (const s of slugs) expect(CiSlug.safeParse(s).success).toBe(true);
    expect(deduplicateSlugs([])).toEqual([]);
  });

  it('refuses duplicate skill slugs instead of writing a manifest whose skills share a file', () => {
    // two skills with one slug would point at the same .devdigest/skills/<slug>.md
    expect(() => buildManifest({ ...agent, skillSlugs: ['a', 'a'] })).toThrow(/unique/);
  });

  it('refuses an agent without a model instead of writing an invalid manifest', () => {
    // the shared schema requires a non-empty model
    expect(() => buildManifest({ ...agent, model: '' })).toThrow();
  });

  it('always names OpenRouter and an OpenRouter model id, whatever provider the agent uses in the studio', () => {
    // the runner calls OpenRouter only, so an Anthropic or OpenAI agent is exported with the matching OpenRouter id
    expect(buildManifest({ ...agent, provider: 'anthropic', model: 'claude-sonnet-4-5-20250929' })).toMatchObject({
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.5',
    });
    expect(buildManifest({ ...agent, provider: 'openai', model: 'gpt-4o' })).toMatchObject({
      provider: 'openrouter',
      model: 'openai/gpt-4o',
    });
    // the YAML the preview shows and the PR commits carries the same provider and model
    const yaml = yamlParse(manifestToYaml(buildManifest({ ...agent, provider: 'anthropic', model: 'claude-3-5-haiku-latest' })));
    expect(yaml).toMatchObject({ provider: 'openrouter', model: 'anthropic/claude-3.5-haiku' });
  });

  it('maps model ids to OpenRouter ids and keeps ids that are already OpenRouter ids', () => {
    // OpenRouter agents and vendor-prefixed ids pass through unchanged
    expect(openRouterModelId('openrouter', 'deepseek/deepseek-v4-flash')).toBe('deepseek/deepseek-v4-flash');
    expect(openRouterModelId('openrouter', 'm-1')).toBe('m-1');
    expect(openRouterModelId('anthropic', 'anthropic/claude-opus-4.1')).toBe('anthropic/claude-opus-4.1');
    // Anthropic ids lose the date suffix and use dots between version digits, as OpenRouter names them
    expect(openRouterModelId('anthropic', 'claude-sonnet-4-20250514')).toBe('anthropic/claude-sonnet-4');
    expect(openRouterModelId('anthropic', 'claude-opus-4-1-20250805')).toBe('anthropic/claude-opus-4.1');
    expect(openRouterModelId('anthropic', 'claude-3-7-sonnet-20250219')).toBe('anthropic/claude-3.7-sonnet');
    // OpenAI ids only get the vendor prefix, dated ids included
    expect(openRouterModelId('openai', 'gpt-4o-2024-08-06')).toBe('openai/gpt-4o-2024-08-06');
    expect(openRouterModelId('openai', 'o3-mini')).toBe('openai/o3-mini');
    // an empty model stays empty, so the schema still refuses it
    expect(openRouterModelId('anthropic', '  ')).toBe('');
  });
});

describe('agentSlug', () => {
  it('is kebab-case, at most 64 chars, and falls back to "agent"', () => {
    expect(agentSlug('  My  Cool-Agent! v2 ')).toBe('my-cool-agent-v2');
    expect(agentSlug('')).toBe('agent');
    expect(agentSlug('!!!')).toBe('agent');
    expect(agentSlug('x'.repeat(200))).toHaveLength(64);
    expect(CiSlug.safeParse(agentSlug('Ünïcode Agent'))).toMatchObject({ success: true });
  });

  it('assignSkillSlugs gives every skill a unique valid slug, in order, even for long or repeated names', () => {
    const long = 'x'.repeat(80);
    const out = assignSkillSlugs([{ name: 'SQL injection' }, { name: 'SQL Injection' }, { name: long }, { name: long }, { name: '!!!' }]);
    // the manifest and the skill file paths share these slugs, so none may be dropped or collide
    expect(out.map((s) => s.slug)).toEqual(['sql-injection', 'sql-injection-2', 'x'.repeat(64), `${'x'.repeat(62)}-2`, 'agent']);
    // every slug is a valid CiSlug (≤ 64 chars), never a path
    for (const s of out) expect(CiSlug.safeParse(s.slug).success).toBe(true);
  });
});

// ---------------------------------------------------------------- memory.jsonl
describe('memoryToJsonl (CI-AC15)', () => {
  it('writes an empty file for no entries', () => {
    // no memory => zero bytes (the file still exists in the bundle)
    expect(memoryToJsonl([])).toBe('');
    expect(estimateMemoryBytes([])).toBe(0);
  });

  it('writes one CiMemoryEntry per line, newest first, and skips malformed entries', () => {
    const older = memoryEntry(1);
    const newer = memoryEntry(2);
    const bad = { ...memoryEntry(3), content: 'x'.repeat(2001) }; // violates the 2000-char contract
    const jsonl = memoryToJsonl([older, bad, newer]);

    expect(jsonl.endsWith('\n')).toBe(true);
    const lines = jsonl.trimEnd().split('\n');
    // malformed entry dropped, rest ordered by updated_at descending
    expect(lines).toHaveLength(2);
    const parsed = lines.map((l) => CiMemoryEntry.parse(JSON.parse(l)));
    expect(parsed.map((e) => e.id)).toEqual(['mem-2', 'mem-1']);
  });

  it('keeps at most 200 lines', () => {
    const entries = Array.from({ length: MEMORY_LINES_MAX + 50 }, (_, i) => memoryEntry(i));
    const lines = memoryToJsonl(entries).trimEnd().split('\n');
    // limit is a hard cap, and the newest entries are the ones kept
    expect(lines).toHaveLength(MEMORY_LINES_MAX);
    expect(JSON.parse(lines[0]!).id).toBe(`mem-${MEMORY_LINES_MAX + 49}`);
  });

  it('keeps the file within 256 KB', () => {
    const big = 'y'.repeat(2000);
    const entries = Array.from({ length: 190 }, (_, i) => memoryEntry(i, { content: big }));
    const jsonl = memoryToJsonl(entries);
    // 190 x ~2.1 KB would be ~400 KB; the byte cap must cut it
    expect(Buffer.byteLength(jsonl, 'utf-8')).toBeLessThanOrEqual(MEMORY_BYTES_MAX);
    expect(jsonl.trimEnd().split('\n').length).toBeLessThan(190);
    expect(estimateMemoryBytes(entries)).toBe(Buffer.byteLength(jsonl, 'utf-8'));
  });
});

describe('memoryToJsonl: memory.jsonl carries the repository entries and every global entry (Q4, CI-AC15)', () => {
  const TARGET = 'repo-target';
  const OTHER = 'repo-other';
  const entries: CiMemoryEntry[] = [
    memoryEntry(1, { id: 'own-repo', scope: 'repo', sources: [{ pr: 1, context: 'c', repo_id: TARGET }] }),
    memoryEntry(2, { id: 'global-here', scope: 'global', sources: [{ pr: 2, context: 'c', repo_id: TARGET }] }),
    memoryEntry(3, { id: 'global-elsewhere', scope: 'global', sources: [{ pr: 3, context: 'c', repo_id: OTHER }] }),
    memoryEntry(4, { id: 'global-by-hand', scope: 'global', sources: [] }),
  ];

  it('writes every global entry, whichever repository it was learned in, newest first', () => {
    const ids = memoryToJsonl(entries).trimEnd().split('\n').map((l) => JSON.parse(l).id as string);
    // no visibility filter: all four entries are written, newest (highest updated_at) first
    expect(ids).toEqual(['global-by-hand', 'global-elsewhere', 'global-here', 'own-repo']);
  });
});

// ---------------------------------------------------------------- verifyArtifact
describe('verifyArtifact (CI-AC17)', () => {
  it('accepts an artifact that matches its run', () => {
    const result = verify(artifactFixture());
    // a genuine artifact is returned parsed
    expect(result.ok).toBe(true);
    expect(result.ok && result.artifact.provenance.pr_number).toBe(7);
  });

  it('matches the repository name case-insensitively', () => {
    // GitHub owner/name casing is not significant
    expect(verify(artifactFixture(), runFixture(), 'ACME/Widgets').ok).toBe(true);
  });

  const mutate = (fn: (a: any) => void) => {
    const a: any = artifactFixture();
    fn(a);
    return a;
  };

  it.each([
    ['not JSON', 'not json {', runFixture(), 'invalid_json'],
    ['a JSON scalar', '42', runFixture(), 'schema'],
    ['schema version 1', mutate((a) => (a.schema_version = 1)), runFixture(), 'unsupported_version'],
    ['an invalid field', mutate((a) => (a.outcome.critical = 'many')), runFixture(), 'schema'],
    ['a malformed head sha', mutate((a) => (a.provenance.head_sha = 'abc')), runFixture(), 'schema'],
    ['a non-GHA ci system', mutate((a) => (a.provenance.ci_system = 'cli')), runFixture(), 'not_gha'],
    ['a different repository id', mutate((a) => (a.provenance.repository_id = 43)), runFixture(), 'repo_mismatch'],
    ['a fork run', artifactFixture(), runFixture({ head_repository_id: 99 }), 'fork'],
    ['a deleted fork (null head repo)', artifactFixture(), runFixture({ head_repository_id: null }), 'fork'],
    ['a PR the run does not belong to', mutate((a) => (a.provenance.pr_number = 8)), runFixture(), 'pr_mismatch'],
    ['a different head sha', mutate((a) => (a.provenance.head_sha = 'c'.repeat(40))), runFixture(), 'sha_mismatch'],
    ['a different run id', mutate((a) => (a.provenance.run_id = 1)), runFixture(), 'run_mismatch'],
    ['another repository name', mutate((a) => (a.provenance.repository = 'evil/other')), runFixture(), 'wrong_repo'],
    // numbers no run produces: JSON 1e400 parses to Infinity; counts and tokens never go negative
    ['an infinite cost (1e400)', JSON.stringify(artifactFixture()).replace('"cost_usd":0.02', '"cost_usd":1e400'), runFixture(), 'schema'],
    ['an infinite duration (1e400)', JSON.stringify(artifactFixture()).replace('"duration_ms":4000', '"duration_ms":1e400'), runFixture(), 'schema'],
    ['a negative cost', mutate((a) => (a.outcome.cost_usd = -0.5)), runFixture(), 'schema'],
    ['a negative count', mutate((a) => (a.outcome.critical = -1)), runFixture(), 'schema'],
    ['negative tokens', mutate((a) => (a.outcome.tokens_in = -5)), runFixture(), 'schema'],
    ['a negative grounding count', mutate((a) => (a.outcome.grounding.dropped = -1)), runFixture(), 'schema'],
    ['a negative finding line', mutate((a) => (a.outcome.findings[0].start_line = -3)), runFixture(), 'schema'],
    ['a count above the maximum', mutate((a) => (a.outcome.findings_count = 1e9)), runFixture(), 'schema'],
    ['tokens above the maximum', mutate((a) => (a.outcome.tokens_out = 1e12)), runFixture(), 'schema'],
    ['a cost above the maximum', mutate((a) => (a.outcome.cost_usd = 1e6)), runFixture(), 'schema'],
    ['a duration above one day', mutate((a) => (a.outcome.duration_ms = 86_400_001)), runFixture(), 'schema'],
    ['a fractional run id', mutate((a) => (a.provenance.run_id = 9001.5)), runFixture(), 'schema'],
    ['a PR number above int4', mutate((a) => (a.provenance.pr_number = 2_147_483_648)), runFixture(), 'schema'],
  ] as const)('rejects %s with reason %s', (_label, artifact, run, reason) => {
    // a forged or mismatched artifact must never be ingested and must say why
    const result = verify(artifact, run as WorkflowRunMeta);
    expect(result).toEqual({ ok: false, reason });
  });
});

// ---------------------------------------------------------------- ingest record
describe('buildIngestRecord (CI-AC18, CI-AC36)', () => {
  const ctx = { agentName: 'Security Agent', repo: REPO };

  it('stores the agent run with the run start time, model, provider, duration, tokens, cost and findings', () => {
    const record = buildIngestRecord(artifactFixture(), runFixture(), ctx);
    // everything the stats and CI Runs read comes from the artifact outcome and the GitHub run
    expect(record.agentRun).toEqual({
      status: 'done',
      ranAt: new Date('2026-12-20T10:00:00.000Z'),
      provider: 'openrouter',
      model: 'm-1',
      durationMs: 4000,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.02,
      // the fixture's artifact carries no cost_source (older runner) -> none stored
      costSource: null,
      findingsCount: 2,
      blockers: 1,
      grounding: '2/3 passed',
      error: null,
    });
  });

  it("buildIngestRecord keeps the artifact's cost_source; none without the field or without a cost; an unknown cost_source fails CiResultArtifact", () => {
    // provider and estimate pass through with a known cost
    for (const source of ['provider', 'estimate'] as const) {
      const a = artifactFixture();
      a.outcome.cost_source = source;
      expect(buildIngestRecord(a, runFixture(), ctx).agentRun.costSource).toBe(source);
    }
    // an artifact of an older runner (field absent) stores no source
    expect(buildIngestRecord(artifactFixture(), runFixture(), ctx).agentRun.costSource).toBeNull();
    // a source without a cost is dropped: nothing to attribute
    const noCost = artifactFixture();
    noCost.outcome.cost_usd = null;
    noCost.outcome.cost_source = 'provider';
    expect(buildIngestRecord(noCost, runFixture(), ctx).agentRun.costSource).toBeNull();
    // an explicit null is accepted and stored as none
    const explicitNull = artifactFixture();
    explicitNull.outcome.cost_source = null;
    expect(buildIngestRecord(explicitNull, runFixture(), ctx).agentRun.costSource).toBeNull();
    // an unknown value is rejected like any artifact that fails the schema
    const forged = JSON.parse(JSON.stringify(artifactFixture()));
    forged.outcome.cost_source = 'invoice';
    expect(CiResultArtifact.safeParse(forged).success).toBe(false);
  });

  it("names the installation's agent and the reviewed head SHA in a trace that validates as a RunTrace", () => {
    // the artifact says "Security Agent", but the run belongs to the installation's (renamed) agent
    const record = buildIngestRecord(artifactFixture(), runFixture(), { ...ctx, agentName: 'Renamed Agent' });
    // the trace configuration carries the provenance; commit_sha is the head commit that was reviewed
    expect(record.runTrace.config).toEqual({
      agent: 'Renamed Agent',
      source: 'ci',
      version: '3',
      model: 'm-1',
      provider: 'openrouter',
      pr: 7,
      commit_sha: SHA,
      config_sha: CONFIG_SHA,
      runner_version: '1.2.3',
      dependencies: { reviewer_core: '0.4.0', node: '22.1.0' },
      repository: REPO,
      actions_run_url: 'https://github.com/acme/widgets/actions/runs/9001',
    });
    // the trace drawer can read it with the shared schema
    expect(RunTrace.safeParse(record.runTrace).success).toBe(true);
    // memory entries keep id, scope and kind; skills are recorded as heading lines; the runner log is kept
    expect(record.runTrace.memory_pulled).toEqual([{ id: 'm1', scope: 'repo', kind: 'convention', text: 'use parameters', pr: null }]);
    expect(record.runTrace.prompt_assembly.skills).toBe('### Skill: sql-injection (ci)');
    expect(record.runTrace.log).toEqual([{ t: '2026-12-20T10:00:00.000Z', kind: 'info', msg: 'start' }]);
  });

  it('the CI run row carries PR number, status, head SHA, start time, counts, verdict and the GitHub link', () => {
    const record = buildIngestRecord(artifactFixture(), runFixture(), ctx);
    // the link and the head SHA come from the GitHub API run, the rest from the verified artifact
    expect(record.ciRun).toMatchObject({
      githubRunId: 9001,
      runAttempt: 1,
      repo: REPO,
      prNumber: 7,
      prTitle: 'Fix the thing',
      headSha: SHA,
      ranAt: new Date('2026-12-20T10:00:00.000Z'),
      status: 'succeeded',
      errorKind: null,
      verdict: 'request_changes',
      gateTriggered: true,
      critical: 1,
      warning: 1,
      suggestion: 0,
      githubUrl: 'https://github.com/acme/widgets/actions/runs/9001',
    });
    // finding summaries are stored, at most what the artifact carried
    expect(record.ciRun.findings).toHaveLength(2);
  });

  it('marks a failed outcome as a failed run with its error kind and no grounding', () => {
    const failed = artifactFixture();
    failed.outcome.status = 'failed';
    failed.outcome.error_kind = 'missing_api_key';
    failed.outcome.grounding = null;
    failed.outcome.tokens_in = null;
    failed.outcome.cost_usd = null;
    const record = buildIngestRecord(failed, runFixture(), ctx);
    // a failed CI run shows up as failed with the reason kept; unknown cost stays unknown
    expect(record.agentRun).toMatchObject({ status: 'failed', error: 'missing_api_key', grounding: null, costUsd: null, tokensIn: null });
    expect(record.ciRun).toMatchObject({ status: 'failed', errorKind: 'missing_api_key' });
    expect(RunTrace.safeParse(record.runTrace).success).toBe(true);
  });

  it('keeps a no-findings outcome as no_findings', () => {
    const clean = artifactFixture();
    clean.outcome.status = 'no_findings';
    clean.outcome.findings = [];
    // CI Runs shows "No findings" for this run, and the agent run is done (not failed)
    expect(buildIngestRecord(clean, runFixture(), ctx).ciRun.status).toBe('no_findings');
    expect(buildIngestRecord(clean, runFixture(), ctx).agentRun.status).toBe('done');
  });

  it('derives counts and status from the findings list, never from the artifact count fields', () => {
    const lying = artifactFixture();
    // the list holds 1 CRITICAL + 1 WARNING; the count fields claim far more
    Object.assign(lying.outcome, { status: 'no_findings', findings_count: 40, critical: 30, warning: 0, suggestion: 10, blockers: 25 });
    const record = buildIngestRecord(lying, runFixture(), ctx);
    // every stored count matches the list, and blockers never exceed it
    expect(record.ciRun).toMatchObject({ status: 'succeeded', critical: 1, warning: 1, suggestion: 0 });
    expect(record.agentRun).toMatchObject({ findingsCount: 2, blockers: 2 });
    expect(record.runTrace.stats.findings).toBe(2);

    const empty = artifactFixture();
    // a "succeeded" claim with an empty list is shown as no findings
    Object.assign(empty.outcome, { findings: [], findings_count: 5, critical: 5 });
    const emptyRecord = buildIngestRecord(empty, runFixture(), ctx);
    expect(emptyRecord.ciRun).toMatchObject({ status: 'no_findings', critical: 0, warning: 0, suggestion: 0 });
    expect(emptyRecord.agentRun).toMatchObject({ findingsCount: 0, blockers: 0 });
  });

  it('truncates an untrusted PR title to 256 chars', () => {
    const record = buildIngestRecord(artifactFixture(), runFixture({ display_title: 't'.repeat(1000) }), ctx);
    // the display title is untrusted text with a length budget
    expect(record.ciRun.prTitle).toHaveLength(PR_TITLE_MAX);
  });
});

// ---------------------------------------------------------------- ci file validation
describe('validateCiFile (CI-AC7)', () => {
  it('rejects an empty or whitespace-only file with a reason', () => {
    expect(validateCiFile('gha', '')).toMatchObject({ valid: false, reason: expect.any(String) });
    expect(validateCiFile('cli', '   \n ')).toMatchObject({ valid: false, reason: expect.any(String) });
  });

  it('rejects a file over 64 KB', () => {
    const result = validateCiFile('jenkins', 'x'.repeat(65537));
    expect(result).toMatchObject({ valid: false });
    expect(!result.valid && result.reason).toMatch(/64 KB/);
  });

  it('rejects malformed or non-mapping YAML for gha and circle', () => {
    for (const target of ['gha', 'circle'] as const) {
      // broken YAML and a YAML list are both not a workflow
      const broken = validateCiFile(target, 'a: [unclosed');
      expect(broken).toMatchObject({ valid: false });
      expect(!broken.valid && broken.reason).toMatch(/YAML/);
      expect(validateCiFile(target, '- a\n- b\n')).toMatchObject({ valid: false });
    }
  });

  it('accepts the generated file of every target', () => {
    for (const target of ['gha', 'circle', 'jenkins', 'cli'] as const) {
      const { contents } = generateCiFile({ target, triggers: ['opened'], postAs: 'none', repo: REPO });
      expect(validateCiFile(target, contents), target).toEqual({ valid: true });
    }
  });
});

// ---------------------------------------------------------------- zip
describe('zip helpers', () => {
  it('createZip stores every file path and content', () => {
    const zip = createZip([
      { path: 'a/b.txt', contents: 'hello' },
      { path: 'bin.js', contents: Buffer.from([1, 2, 3]) },
    ]);
    const files = unzipSync(zip);
    // paths in the archive are exactly the paths given
    expect(Object.keys(files).sort()).toEqual(['a/b.txt', 'bin.js']);
    expect(strFromU8(files['a/b.txt']!)).toBe('hello');
    expect(Array.from(files['bin.js']!)).toEqual([1, 2, 3]);
  });

  it('extractArtifactFromZip returns the result file raw and parsed', () => {
    const zip = createZip([{ path: RESULT_FILE, contents: '{"a":1}' }]);
    const out = extractArtifactFromZip(zip);
    expect(out.raw).toBe('{"a":1}');
    expect(out.parsed).toEqual({ a: 1 });
  });

  it('extractArtifactFromZip rejects a missing result file, bad zip, bad JSON and an oversized zip', () => {
    // each failure mode must throw rather than yield a partial artifact
    expect(() => extractArtifactFromZip(createZip([{ path: 'other.json', contents: '{}' }]))).toThrow(/not found/);
    expect(() => extractArtifactFromZip(Buffer.from('definitely not a zip'))).toThrow(/unzip/);
    expect(() => extractArtifactFromZip(createZip([{ path: RESULT_FILE, contents: '{oops' }]))).toThrow(/parse/);
    expect(() => extractArtifactFromZip(createZip([{ path: RESULT_FILE, contents: '{}' }]), 10)).toThrow(/exceeds/);
  });

  it('extractArtifactFromZip refuses a small zip whose result file unpacks above the cap', () => {
    const bomb = createZip([{ path: RESULT_FILE, contents: ' '.repeat(5000) }]);
    // the compressed size passes, the declared unpacked size does not: nothing is inflated
    expect(bomb.length).toBeLessThan(1000);
    expect(() => extractArtifactFromZip(bomb, 1000)).toThrow(/unpacked/);
  });
});

// ---------------------------------------------------------------- installation helpers
describe('installation helpers', () => {
  it('ciFileVersion is a stable 12-hex digest that changes with the content', () => {
    const v = ciFileVersion('abc');
    // sha256("abc") starts with ba7816bf8f01
    expect(v).toBe('ba7816bf8f01');
    expect(ciFileVersion('abc')).toBe(v);
    expect(ciFileVersion('abd')).not.toBe(v);
  });

  it('update is available only when the agent moved past the exported manifest version', () => {
    expect(isUpdateAvailable(4, 3)).toBe(true);
    expect(isUpdateAvailable(3, 3)).toBe(false);
    expect(isUpdateAvailable(2, 3)).toBe(false);
    expect(isUpdateAvailable(5, undefined)).toBe(false);
  });

  it('only GitHub Actions runs are ingested automatically', () => {
    expect(areRunsIngested('gha')).toBe(true);
    for (const t of ['circle', 'jenkins', 'cli']) expect(areRunsIngested(t)).toBe(false);
  });

  it('reads the PR number from a GitHub pull-request URL', () => {
    // the setup PR number is stored so a refresh can read the PR state
    expect(prNumberFromUrl('https://github.com/acme/widgets/pull/12')).toBe(12);
    expect(prNumberFromUrl('https://github.com/acme/widgets/pull/12/files')).toBe(12);
    // anything else has no number
    expect(prNumberFromUrl('https://github.com/acme/widgets')).toBeNull();
    expect(prNumberFromUrl(null)).toBeNull();
  });

  it('maps the setup PR state to the installation status (CI-AC19)', () => {
    // merged → active, closed without merge → pr_closed, open → unchanged
    expect(statusFromSetupPr('merged')).toBe('active');
    expect(statusFromSetupPr('closed')).toBe('pr_closed');
    expect(statusFromSetupPr('open')).toBeNull();
  });
});
