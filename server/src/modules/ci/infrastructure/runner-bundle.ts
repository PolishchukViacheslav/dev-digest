import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { RunnerBundleSource } from '../ports.js';

/**
 * Load the runner bundle from the filesystem.
 * Reads from agent-runner/dist/, skips .map and .d.ts files, requires index.js.
 * Max 5 MB total size.
 */
export class FileSystemRunnerBundle implements RunnerBundleSource {
  constructor(private bundleDir: string, private maxSize: number = 5 * 1024 * 1024) {}

  async list(): Promise<Array<{ path: string; size: number }>> {
    try {
      const files: Array<{ path: string; size: number }> = [];
      let totalSize = 0;

      const walk = (dir: string, relativePath: string = '') => {
        const entries = readdirSync(dir);
        for (const entry of entries) {
          const fullPath = join(dir, entry);
          const relPath = relativePath ? `${relativePath}/${entry}` : entry;

          // Skip .map and .d.ts files
          if (entry.endsWith('.map') || entry.endsWith('.d.ts')) continue;

          const stat = statSync(fullPath);
          if (stat.isDirectory()) {
            walk(fullPath, relPath);
          } else {
            const size = stat.size;
            totalSize += size;
            files.push({ path: `.devdigest/runner/${relPath}`, size });
          }
        }
      };

      walk(this.bundleDir);

      // Check for index.js
      const hasIndex = files.some((f) => f.path.endsWith('index.js'));
      if (!hasIndex) {
        return [];
      }

      // Check total size
      if (totalSize > this.maxSize) {
        return [];
      }

      return files;
    } catch {
      return [];
    }
  }

  async read(): Promise<Buffer | null> {
    try {
      const files = await this.list();
      if (files.length === 0) return null;

      // For now, return a dummy buffer that represents the bundle
      // In a real implementation, this would read all files and package them
      // This is deferred to the actual zip implementation in export.service
      return Buffer.from('');
    } catch {
      return null;
    }
  }
}
