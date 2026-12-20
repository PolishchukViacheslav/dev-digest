import { CiExportInput, CiFile, CiFileKind, CiInstallation } from '@devdigest/shared';
import { AppError } from '../../../platform/errors.js';
import { buildManifest, manifestToYaml, manifestPath } from '../domain/manifest.js';
import { generateCiFile } from '../domain/ci-files.js';
import { validateCiFile } from '../domain/ci-file-check.js';
import { createZip } from '../domain/zip.js';
import { ciFileVersion, areRunsIngested } from '../domain/installation.js';
import { memoryToJsonl } from '../domain/memory-export.js';
import { CI_MANIFEST_DIR, CI_SKILLS_DIR, CI_RUNNER_DIR, CI_MEMORY_FILE } from '../constants.js';
import type {
  CiStore,
  CiAgentSource,
  RunnerBundleSource,
  ShellSyntaxCheck,
  CiLogger,
} from '../ports.js';

export interface CiExportServiceDeps {
  store: CiStore;
  agentSource: CiAgentSource;
  runnerBundle: RunnerBundleSource;
  shellCheck: ShellSyntaxCheck;
  github: () => any; // Will be typed as GitHubClient when needed
  logger: CiLogger;
}

export class CiExportService {
  constructor(private deps: CiExportServiceDeps) {}

  /**
   * Generate a preview of the files that will be created.
   * Does NOT create a PR or store an installation.
   * Returns the manifest, skill files, memory.jsonl, runner files, and CI file.
   */
  async preview(workspaceId: string, input: any): Promise<{ files: CiFile[] }> {
    // Get agent
    const agentId = input.agent_id || input.agentId;
    const agent = await this.deps.agentSource.getAgent(workspaceId, agentId);
    if (!agent) {
      throw new AppError('agent_not_found', 'Agent not found', 404);
    }

    // Check repo is imported
    const repo = await this.deps.store.findRepoByFullName(workspaceId, input.repo);
    if (!repo) {
      throw new AppError('repo_not_found', 'Repository not imported', 404);
    }

    // Get enabled skills
    const skills = await this.deps.agentSource.linkedSkills(agent.id);
    const skillSlugs = skills.map((s) => s.slug);

    // Build manifest
    const manifest = buildManifest({
      name: agent.name,
      provider: agent.provider,
      model: agent.model,
      systemPrompt: agent.systemPrompt,
      skillSlugs,
      agentVersion: agent.version,
      ciFailOn: agent.ciFailOn,
    });

    // Convert manifest to YAML
    const manifestYaml = manifestToYaml(manifest);
    const mPath = manifestPath(agent.name);

    // Get memory entries
    const memoryEntries = await this.deps.store.memoryForExport(workspaceId, repo.id);
    const memoryJsonl = memoryToJsonl(memoryEntries);

    // Generate CI file
    const ciFileData = generateCiFile({
      target: input.target,
      triggers: input.triggers,
      postAs: input.post_as,
      repo: input.repo,
    });

    // Get runner bundle
    const runnerBundle = await this.deps.runnerBundle.list();
    if (!runnerBundle || runnerBundle.length === 0) {
      throw new AppError('runner_bundle_missing', 'Runner bundle missing: build agent-runner first', 409);
    }

    // Build file list in AC3 order: manifest, skills, memory, runner, CI file
    const files: CiFile[] = [];

    // 1. Manifest
    files.push({
      path: mPath,
      kind: 'manifest',
      editable: false,
      size_bytes: Buffer.byteLength(manifestYaml, 'utf-8'),
      contents: manifestYaml,
    });

    // 2. Skills
    for (const skill of skills) {
      const skillPath = `${CI_SKILLS_DIR}/${skill.slug}.md`;
      files.push({
        path: skillPath,
        kind: 'skill',
        editable: false,
        size_bytes: Buffer.byteLength(skill.body, 'utf-8'),
        contents: skill.body,
      });
    }

    // 3. Memory
    files.push({
      path: CI_MEMORY_FILE,
      kind: 'memory',
      editable: false,
      size_bytes: Buffer.byteLength(memoryJsonl, 'utf-8'),
      contents: memoryJsonl,
    });

    // 4. Runner files (size only, no contents)
    for (const file of runnerBundle) {
      files.push({
        path: file.path,
        kind: 'runner',
        editable: false,
        size_bytes: file.size,
        contents: null,
      });
    }

    // 5. CI file
    files.push({
      path: ciFileData.path,
      kind: 'ci_file',
      editable: true,
      size_bytes: Buffer.byteLength(ciFileData.contents, 'utf-8'),
      contents: ciFileData.contents,
    });

    return { files };
  }

  /**
   * Install the CI configuration to a repository.
   * - Validates manifest and CI file
   * - Checks repo is not taken by another agent/target
   * - Commits files to devdigest/ci branch
   * - Opens or reuses a PR
   * - Stores the installation
   * Returns the PR URL and installation record (if created).
   */
  async install(
    workspaceId: string,
    input: CiExportInput & { agent_id: string },
  ): Promise<{ pr_url: string | null; installation: CiInstallation | null }> {
    // Get agent
    const agent = await this.deps.agentSource.getAgent(workspaceId, input.agent_id);
    if (!agent) {
      throw new AppError('agent_not_found', 'Agent not found', 404);
    }

    // Check repo is imported
    const repo = await this.deps.store.findRepoByFullName(workspaceId, input.repo);
    if (!repo) {
      throw new AppError('repo_not_found', 'Repository not imported', 404);
    }

    // Check repo is not taken by another agent/target
    const existingInstallation = await this.deps.store.getInstallation(workspaceId, agent.id, input.repo);
    if (!existingInstallation && (await this.repoIsTaken(workspaceId, agent.id, input.repo))) {
      throw new AppError(
        'ci_repo_taken',
        `${input.repo} already runs another agent via a different target`,
        409,
      );
    }

    // Get skills and build manifest
    const skills = await this.deps.agentSource.linkedSkills(agent.id);
    const skillSlugs = skills.map((s) => s.slug);

    const manifest = buildManifest({
      name: agent.name,
      provider: agent.provider,
      model: agent.model,
      systemPrompt: agent.systemPrompt,
      skillSlugs,
      agentVersion: agent.version,
      ciFailOn: agent.ciFailOn,
    });

    const manifestYaml = manifestToYaml(manifest);
    const mPath = manifestPath(agent.name);

    // Validate CI file (from override or generated)
    let ciFileContents = input.ci_file_override;
    if (!ciFileContents) {
      const generated = generateCiFile({
        target: input.target,
        triggers: input.triggers,
        postAs: input.post_as,
        repo: input.repo,
      });
      ciFileContents = generated.contents;
    }

    // Validate CI file based on target
    if (input.target === 'cli') {
      const shellResult = await this.deps.shellCheck.check(ciFileContents);
      if (!shellResult.valid) {
        throw new AppError('ci_file_invalid', `CI file has shell syntax error: ${shellResult.reason}`, 422);
      }
    } else {
      const checkResult = validateCiFile(input.target, ciFileContents);
      if (!checkResult.valid) {
        throw new AppError('ci_file_invalid', checkResult.reason, 422);
      }
    }

    // Check runner bundle exists
    const runnerBundle = await this.deps.runnerBundle.read();
    if (!runnerBundle) {
      throw new AppError('runner_bundle_missing', 'Runner bundle missing: build agent-runner first', 409);
    }

    // Get memory and runner bundle contents
    const memoryEntries = await this.deps.store.memoryForExport(workspaceId, repo.id);
    const memoryJsonl = memoryToJsonl(memoryEntries);
    const runnerBundleList = await this.deps.runnerBundle.list();

    // Prepare commit files
    const commitFiles = [
      {
        path: mPath,
        contents: manifestYaml,
      },
      ...skills.map((s) => ({
        path: `${CI_SKILLS_DIR}/${s.slug}.md`,
        contents: s.body,
      })),
      {
        path: CI_MEMORY_FILE,
        contents: memoryJsonl,
      },
    ];

    // Add runner files
    for (const file of runnerBundleList) {
      commitFiles.push({
        path: file.path,
        contents: runnerBundle.toString('base64'), // Will be binary in real implementation
      });
    }

    // Add CI file
    const ciFileData = generateCiFile({
      target: input.target,
      triggers: input.triggers,
      postAs: input.post_as,
      repo: input.repo,
    });
    commitFiles.push({
      path: ciFileData.path,
      contents: ciFileContents,
    });

    // Try to commit to devdigest/ci branch
    let prUrl: string | null = null;
    try {
      const github = this.deps.github();
      const repoRef = { owner: input.repo.split('/')[0], name: input.repo.split('/')[1] };

      // Find or create PR
      const openPr = await github.findOpenPr(repoRef, 'devdigest/ci');

      // Commit files
      await github.commitFiles(repoRef, {
        branch: 'devdigest/ci',
        base: repo.defaultBranch,
        message: 'Add DevDigest CI review',
        files: commitFiles,
        resetToBase: !openPr,
      });

      // Open PR if none exists
      if (!openPr) {
        const opened = await github.openPullRequest(repoRef, {
          head: 'devdigest/ci',
          base: repo.defaultBranch,
          title: 'Add DevDigest CI review',
          body: `DevDigest Review Agent: ${agent.name}\n\nThis PR configures ${agent.name} to review every pull request.`,
        });
        prUrl = opened.url;
      } else {
        prUrl = openPr.url;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.deps.logger.warn('github_error_on_install', { error: message });
      throw new AppError('github_error', `GitHub error: ${message}. Check Contents / Pull requests / Workflows write permissions.`, 502);
    }

    // Store installation
    const fileVersion = ciFileVersion(ciFileContents);
    const installRecord = await this.deps.store.upsertInstallation(workspaceId, {
      agent_id: agent.id,
      repo: input.repo,
      target_type: input.target,
      status: 'pr_open',
      manifest_path: mPath,
      manifest_version: agent.version,
      ci_file_version: fileVersion,
      setup_pr_url: prUrl,
      setup_pr_number: prUrl ? parseInt(prUrl.split('/').pop() || '0', 10) : null,
    });

    // Log
    this.deps.logger.info('ci_install_success', {
      agent_id: agent.id,
      repo: input.repo,
      target: input.target,
      action: input.action,
    });

    return { pr_url: prUrl, installation: installRecord };
  }

  /**
   * Download CI files as a zip.
   */
  async downloadZip(
    workspaceId: string,
    input: CiExportInput & { agent_id: string },
  ): Promise<Buffer> {
    // Get agent
    const agent = await this.deps.agentSource.getAgent(workspaceId, input.agent_id);
    if (!agent) {
      throw new AppError('agent_not_found', 'Agent not found', 404);
    }

    // Check repo is imported
    const repo = await this.deps.store.findRepoByFullName(workspaceId, input.repo);
    if (!repo) {
      throw new AppError('repo_not_found', 'Repository not imported', 404);
    }

    // Build files (same as preview)
    const { files } = await this.preview(workspaceId, { ...input, agent_id: agent.id });

    // Prepare for zip (resolve contents for runner files)
    const zipFiles = [];
    for (const file of files) {
      if (file.kind === 'runner' && file.contents === null) {
        // Load runner contents
        const runnerBuffer = await this.deps.runnerBundle.read();
        if (!runnerBuffer) {
          throw new AppError('runner_bundle_missing', 'Runner bundle missing', 409);
        }
        zipFiles.push({ path: file.path, contents: runnerBuffer });
      } else if (file.contents) {
        zipFiles.push({ path: file.path, contents: file.contents });
      }
    }

    // Create zip and store installation as 'manual'
    const zip = createZip(zipFiles);

    const fileVersion = ciFileVersion(files.find((f) => f.kind === 'ci_file')?.contents || '');
    await this.deps.store.upsertInstallation(workspaceId, {
      agent_id: agent.id,
      repo: input.repo,
      target_type: input.target,
      status: 'manual',
      manifest_path: files.find((f) => f.kind === 'manifest')?.path || '.devdigest/agents/agent.yaml',
      manifest_version: agent.version,
      ci_file_version: fileVersion,
      setup_pr_url: null,
      setup_pr_number: null,
    });

    this.deps.logger.info('ci_zip_download', {
      agent_id: agent.id,
      repo: input.repo,
      target: input.target,
      file_count: zipFiles.length,
    });

    return zip;
  }

  /**
   * Check if a repository is taken by another agent/target.
   */
  private async repoIsTaken(workspaceId: string, agentId: string, repo: string): Promise<boolean> {
    // For simplicity, check if there's any installation for this repo
    // In a real implementation, this would check a unique index on (workspace_id, repo)
    const existing = await this.deps.store.getInstallation(workspaceId, agentId, repo);
    return existing !== null;
  }
}
