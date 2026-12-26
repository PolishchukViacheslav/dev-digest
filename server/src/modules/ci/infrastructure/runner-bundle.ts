import { readdir, readFile, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { CI_RUNNER_ENTRY, RUNNER_BUNDLE_MAX } from '../constants.js';
import type { RunnerBundleLoad, RunnerBundleSource, RunnerFile } from '../ports.js';

/**
 * The built runner read from `agent-runner/dist/` (`npm run build` there; ncc output).
 * Every file is shipped with its exact bytes: ncc may split dynamic imports into extra chunks next to
 * `index.js`, and `package.json` marks the bundle as ESM. Source maps and type declarations are skipped.
 * A missing directory, a missing or empty `index.js`, any empty file or a bundle over 5 MB is refused,
 * so an export can never ship an empty or partial runner.
 */
export class FileSystemRunnerBundle implements RunnerBundleSource {
  constructor(
    private readonly bundleDir: string,
    private readonly maxBytes: number = RUNNER_BUNDLE_MAX,
  ) {}

  async load(): Promise<RunnerBundleLoad> {
    let entries: string[];
    try {
      entries = await readdir(this.bundleDir, { recursive: true });
    } catch {
      return { ok: false, reason: `no build output at ${this.bundleDir}` };
    }

    const files: RunnerFile[] = [];
    let total = 0;
    for (const entry of [...entries].sort()) {
      const path = entry.split(sep).join('/');
      if (path.endsWith('.map') || path.endsWith('.d.ts')) continue;
      const fullPath = join(this.bundleDir, entry);
      if (!(await stat(fullPath)).isFile()) continue;

      const bytes = await readFile(fullPath);
      if (bytes.length === 0) return { ok: false, reason: `${path} in the runner bundle is empty` };
      total += bytes.length;
      if (total > this.maxBytes) {
        return { ok: false, reason: `the runner bundle exceeds ${this.maxBytes} bytes` };
      }
      files.push({ path, bytes });
    }

    if (!files.some((f) => f.path === CI_RUNNER_ENTRY)) {
      return { ok: false, reason: `${CI_RUNNER_ENTRY} is missing from ${this.bundleDir}` };
    }
    return { ok: true, files };
  }
}
