import type { CiExport, CiExportInput, CiFile, CiFileKind, CiInstallation, CiTarget } from '@devdigest/shared';
import { AppError } from '../../../platform/errors.js';
import { buildManifest, manifestToYaml, manifestPath } from '../domain/manifest.js';
import { generateCiFile } from '../domain/ci-files.js';
import { validateCiFile } from '../domain/ci-file-check.js';
import { createZip } from '../domain/zip.js';
import { ciFileVersion, prNumberFromUrl } from '../domain/installation.js';
import { isForeignGlobal, memoryToJsonl, publishableMemory } from '../domain/memory-export.js';
import { agentSlug, assignSkillSlugs } from '../domain/slug.js';
import { CI_BRANCH, CI_MEMORY_FILE, CI_RUNNER_DIR, CI_SKILLS_DIR, SETUP_PR_TITLE } from '../constants.js';
import type {
  CiAgent,
  CiAgentSource,
  CiGitHubFactory,
  CiLogger,
  CiRepoRef,
  CiStore,
  RunnerBundleSource,
  ShellSyntaxCheck,
} from '../ports.js';

export interface CiExportServiceDeps {
  store: CiStore;
  agentSource: CiAgentSource;
  runnerBundle: RunnerBundleSource;
  shellCheck: ShellSyntaxCheck;
  github: CiGitHubFactory;
  logger: CiLogger;
}

/** One exported file with its exact bytes. `contents` is the text shown in Preview (null for runner files). */
interface BundleFile {
  path: string;
  kind: CiFileKind;
  editable: boolean;
  bytes: Buffer;
  contents: string | null;
}

interface Assembled {
  agent: CiAgent;
  repo: CiRepoRef;
  manifestPath: string;
  ciFile: BundleFile;
  files: BundleFile[];
}

export const TARGET_LABELS: Record<CiTarget, string> = {
  gha: 'GitHub Actions',
  circle: 'CircleCI',
  jenkins: 'Jenkins',
  cli: 'Generic CLI',
};

/** Strict UTF-8 that keeps a BOM, so decoding and re-encoding gives back the same bytes. */
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const textFile = (path: string, kind: CiFileKind, contents: string, editable = false): BundleFile => ({
  path,
  kind,
  editable,
  bytes: Buffer.from(contents, 'utf-8'),
  contents,
});

const toCiFile = (f: BundleFile): CiFile => ({
  path: f.path,
  kind: f.kind,
  editable: f.editable,
  size_bytes: f.bytes.length,
  contents: f.contents,
});

function repoRef(fullName: string): { owner: string; name: string } {
  const [owner = '', name = ''] = fullName.split('/');
  return { owner, name };
}

/**
 * The text committed for a file. GitHub commits carry text, so a runner file is decoded as strict
 * UTF-8 and must encode back to exactly the same bytes; anything else is refused, never mangled.
 */
function commitText(file: BundleFile): string {
  if (file.contents !== null) return file.contents;
  let text: string;
  try {
    text = UTF8.decode(file.bytes);
  } catch {
    text = '';
  }
  if (!Buffer.from(text, 'utf-8').equals(file.bytes)) {
    throw new AppError(
      'runner_bundle_invalid',
      `Runner bundle file ${file.path} is not UTF-8 text and cannot be committed byte for byte`,
      409,
    );
  }
  return text;
}

/**
 * Export an agent to a repository's CI (Flow A): preview the files, open or update the setup PR on
 * `devdigest/ci`, or download them as a zip. One installation per repository (one agent, one target).
 */
export class CiExportService {
  constructor(private readonly deps: CiExportServiceDeps) {}

  /**
   * The files that would be created (CI-AC3). Nothing is written. GitHub is asked only for the
   * repository's visibility, and only when global memory from other repositories is at stake.
   */
  async preview(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const { files } = await this.assemble(workspaceId, agentId, input, { forWrite: false });
    return { installation: null, files: files.map(toCiFile), pr_url: null };
  }

  /**
   * Write every file in one commit on `devdigest/ci` and open the setup PR, or add a commit to the
   * open one (CI-AC5, CI-AC24). With no open PR the branch is first reset to the default branch (Q21).
   * Refusals (repo taken, invalid CI file, missing runner) happen before any GitHub call, and a GitHub
   * failure stores nothing (CI-AC7).
   */
  async install(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const assembled = await this.assemble(workspaceId, agentId, input, { forWrite: true });
    const { agent, repo, files, ciFile } = assembled;
    await this.checkCiFile(input.target, ciFile.contents ?? '');
    const commitFiles = files.map((f) => ({ path: f.path, contents: commitText(f) }));

    let prUrl: string;
    let reusedPr: boolean;
    try {
      const github = await this.deps.github();
      const ref = repoRef(repo.fullName);
      const openPr = await github.findOpenPr(ref, CI_BRANCH);
      reusedPr = openPr !== null;
      await github.commitFiles(ref, {
        branch: CI_BRANCH,
        base: repo.defaultBranch,
        message: reusedPr ? `Update DevDigest CI review (${agent.name})` : SETUP_PR_TITLE,
        files: commitFiles,
        resetToBase: !reusedPr,
      });
      prUrl = openPr
        ? openPr.url
        : (
            await github.openPullRequest(ref, {
              head: CI_BRANCH,
              base: repo.defaultBranch,
              title: SETUP_PR_TITLE,
              body: this.prBody(agent.name, input.target, ciFile.path),
            })
          ).url;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log(agent.id, input, files.length, 'github_error');
      throw new AppError(
        'github_error',
        `GitHub refused the export: ${message}. The studio token needs Contents, Pull requests and Workflows write access to ${repo.fullName}.`,
        502,
      );
    }

    const installation = await this.deps.store.upsertInstallation(workspaceId, {
      agent_id: agent.id,
      repo: repo.fullName,
      target_type: input.target,
      status: 'pr_open',
      manifest_path: assembled.manifestPath,
      manifest_version: agent.version,
      ci_file_version: ciFileVersion(ciFile.contents ?? ''),
      setup_pr_url: prUrl,
      setup_pr_number: prNumberFromUrl(prUrl),
    });
    this.log(agent.id, input, files.length, reusedPr ? 'pr_updated' : 'pr_opened');
    return { installation, files: files.map(toCiFile), pr_url: prUrl };
  }

  /** One zip with exactly the Preview files at their repository paths; records a Manual installation (CI-AC6). */
  async downloadZip(
    workspaceId: string,
    agentId: string,
    input: CiExportInput,
  ): Promise<{ zip: Buffer; fileName: string; installation: CiInstallation }> {
    const assembled = await this.assemble(workspaceId, agentId, input, { forWrite: true });
    const { agent, repo, files, ciFile } = assembled;
    await this.checkCiFile(input.target, ciFile.contents ?? '');

    const zip = createZip(files.map((f) => ({ path: f.path, contents: f.bytes })));
    const installation = await this.deps.store.upsertInstallation(workspaceId, {
      agent_id: agent.id,
      repo: repo.fullName,
      target_type: input.target,
      status: 'manual',
      manifest_path: assembled.manifestPath,
      manifest_version: agent.version,
      ci_file_version: ciFileVersion(ciFile.contents ?? ''),
      setup_pr_url: null,
      setup_pr_number: null,
    });
    this.log(agent.id, input, files.length, 'zip');
    return { zip, fileName: `devdigest-ci-${agentSlug(agent.name)}.zip`, installation };
  }

  /**
   * Build the file set in Preview order: manifest, skills, memory, runner, CI file.
   * `forWrite` enforces one installation per repository before anything else is read (Q1-b, Q2).
   */
  private async assemble(
    workspaceId: string,
    agentId: string,
    input: CiExportInput,
    opts: { forWrite: boolean },
  ): Promise<Assembled> {
    const agent = await this.deps.agentSource.getAgent(workspaceId, agentId);
    if (!agent) throw new AppError('agent_not_found', 'Agent not found', 404);

    const repo = await this.deps.store.findRepoByFullName(workspaceId, input.repo);
    if (!repo) throw new AppError('repo_not_found', `${input.repo} is not an imported repository`, 404);

    const existing = await this.deps.store.installationForRepo(workspaceId, repo.fullName);
    const ownInstallation = existing && existing.installation.agent_id === agent.id ? existing.installation : null;
    if (opts.forWrite && existing) {
      const installed = existing.installation;
      if (installed.agent_id !== agent.id || installed.target_type !== input.target) {
        throw new AppError(
          'ci_repo_taken',
          `${repo.fullName} already runs the agent "${existing.agentName}" via ${TARGET_LABELS[installed.target_type]}. ` +
            'A repository has one DevDigest CI installation: one agent and one target.',
          409,
          { agent_id: installed.agent_id, agent_name: existing.agentName, target: installed.target_type },
        );
      }
    }

    const bundle = await this.deps.runnerBundle.load();
    if (!bundle.ok) {
      throw new AppError(
        'runner_bundle_missing',
        `Runner bundle missing: build agent-runner first (cd agent-runner && pnpm install --frozen-lockfile && npm run build). ${bundle.reason}.`,
        409,
      );
    }

    const skills = assignSkillSlugs(await this.deps.agentSource.linkedSkills(agent.id));
    const manifest = buildManifest({
      name: agent.name,
      provider: agent.provider,
      model: agent.model,
      systemPrompt: agent.systemPrompt,
      skillSlugs: skills.map((s) => s.slug),
      agentVersion: agent.version,
      ciFailOn: agent.ciFailOn,
      strategy: agent.strategy,
    });
    // an update reuses the stored manifest path, so renaming the agent never leaves two manifests
    const mPath = ownInstallation?.manifest_path ?? manifestPath(agent.name);
    const memory = memoryToJsonl(await this.exportableMemory(workspaceId, repo));

    const generated = generateCiFile({
      target: input.target,
      triggers: input.triggers,
      postAs: input.post_as,
      repo: repo.fullName,
    });
    const override = opts.forWrite && input.ci_file_override?.trim() ? input.ci_file_override : null;
    const ciFile = textFile(generated.path, 'ci_file', override ?? generated.contents, true);

    const files: BundleFile[] = [
      textFile(mPath, 'manifest', manifestToYaml(manifest)),
      ...skills.map((s) => textFile(`${CI_SKILLS_DIR}/${s.slug}.md`, 'skill', s.body)),
      textFile(CI_MEMORY_FILE, 'memory', memory),
      ...bundle.files.map((f) => ({
        path: `${CI_RUNNER_DIR}/${f.path}`,
        kind: 'runner' as const,
        editable: false,
        bytes: f.bytes,
        contents: null,
      })),
      ciFile,
    ];
    return { agent, repo, manifestPath: mPath, ciFile, files };
  }

  /**
   * Memory for `.devdigest/memory.jsonl` (Q4: the repository's entries + global ones). The file is
   * published with the repository, so global entries learned in other repositories are kept only
   * when GitHub says the repository is private. The visibility is asked only when such an entry
   * exists (Install stays within its GitHub call budget otherwise); when it cannot be read, the
   * repository is treated as public (fail closed).
   */
  private async exportableMemory(workspaceId: string, repo: CiRepoRef) {
    const entries = await this.deps.store.memoryForExport(workspaceId, repo.id);
    if (!entries.some((e) => isForeignGlobal(e, repo.id))) return entries;
    let isPrivate = false;
    try {
      const github = await this.deps.github();
      isPrivate = (await github.getRepoVisibility(repoRef(repo.fullName))) === 'private';
    } catch (err) {
      this.deps.logger.warn('ci.export.visibility_unknown', {
        repo: repo.fullName,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
    return publishableMemory(entries, { repoId: repo.id, isPrivate });
  }

  /** CI-AC7: YAML targets must parse, the CLI script must pass `bash -n`. */
  private async checkCiFile(target: CiTarget, contents: string): Promise<void> {
    const basic = validateCiFile(target, contents);
    if (!basic.valid) throw new AppError('ci_file_invalid', basic.reason, 422);
    if (target === 'cli') {
      const shell = await this.deps.shellCheck.check(contents);
      if (!shell.valid) {
        throw new AppError('ci_file_invalid', `CI file has a shell syntax error: ${shell.reason}`, 422);
      }
    }
  }

  private prBody(agentName: string, target: CiTarget, ciFilePath: string): string {
    return [
      `Adds the DevDigest CI review: the agent **${agentName}** reviews every pull request (${TARGET_LABELS[target]}).`,
      '',
      `Files: the agent manifest and skills under \`.devdigest/\`, \`${CI_MEMORY_FILE}\`, the bundled runner in`,
      `\`${CI_RUNNER_DIR}/\` and \`${ciFilePath}\`. Please review the CI file before merging.`,
      '',
      'Before the first review: add the `OPENROUTER_API_KEY` secret to this repository\'s CI.',
      'To block merges: set "Fail CI on" for the agent in DevDigest, then make "DevDigest Review" a required status check.',
    ].join('\n');
  }

  private log(agentId: string, input: CiExportInput, fileCount: number, outcome: string): void {
    this.deps.logger.info('ci.export', {
      agent_id: agentId,
      repo: input.repo,
      target: input.target,
      action: input.action,
      file_count: fileCount,
      outcome,
    });
  }
}
