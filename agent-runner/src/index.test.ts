import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isEntryModule } from './index.js';

/**
 * The CLI entry check. When it wrongly says "not the entry", `node .devdigest/runner/index.js` exits 0
 * without reviewing, and the CI job goes green with no review (fail open). The old check compared
 * `import.meta.url` with `file://${argv[1]}`, which never matches a path with a space (the URL is
 * percent-encoded) or a symlinked checkout (Node resolves the entry through the link).
 */

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

/** `<tmp>/my repo/.devdigest/runner/index.js` plus a symlink `<tmp>/linked` → `<tmp>/my repo/.devdigest`. */
function checkout(): { entry: string; linked: string; moduleUrl: string } {
  dir = mkdtempSync(path.join(tmpdir(), 'runner-entry-'));
  const runnerDir = path.join(dir, 'my repo', '.devdigest', 'runner');
  mkdirSync(runnerDir, { recursive: true });
  const entry = path.join(runnerDir, 'index.js');
  writeFileSync(entry, '');
  symlinkSync(path.join(dir, 'my repo', '.devdigest'), path.join(dir, 'linked'));
  // Node reports the real path of the entry as a file URL (macOS tmpdir itself is a symlink)
  return { entry, linked: path.join(dir, 'linked', 'runner', 'index.js'), moduleUrl: pathToFileURL(realpathSync(entry)).href };
}

describe('isEntryModule', () => {
  it('recognises the entry started from a path with spaces, through a symlink, relative or without .js', () => {
    const { entry, linked, moduleUrl } = checkout();
    // the URL Node gives the module is percent-encoded, so a hand-built file:// string would miss it
    expect(moduleUrl).toContain('my%20repo');
    expect(`file://${entry}`).not.toBe(moduleUrl);
    // every way CI may start the runner is the entry
    expect(isEntryModule(moduleUrl, entry)).toBe(true);
    expect(isEntryModule(moduleUrl, linked)).toBe(true);
    expect(isEntryModule(moduleUrl, path.relative(process.cwd(), entry))).toBe(true);
    expect(isEntryModule(moduleUrl, entry.replace(/\.js$/, ''))).toBe(true);
  });

  it('is false when the module is imported by another program (tests, tools)', () => {
    const { moduleUrl } = checkout();
    const other = path.join(dir, 'vitest.mjs');
    writeFileSync(other, '');
    // importing the module never starts a review
    expect(isEntryModule(moduleUrl, other)).toBe(false);
    expect(isEntryModule(moduleUrl, path.join(dir, 'missing.js'))).toBe(false);
    expect(isEntryModule(moduleUrl, undefined)).toBe(false);
  });
});

describe('built bundle (dist/index.js)', () => {
  it.skipIf(!existsSync(path.join(DIST, 'index.js')))(
    'runs main from a checkout path with spaces and through a symlink (fails closed without CI env)',
    () => {
      dir = mkdtempSync(path.join(tmpdir(), 'runner-bundle-'));
      const runnerDir = path.join(dir, 'my repo', '.devdigest', 'runner');
      mkdirSync(path.dirname(runnerDir), { recursive: true });
      cpSync(DIST, runnerDir, { recursive: true });
      symlinkSync(path.join(dir, 'my repo', '.devdigest'), path.join(dir, 'linked'));

      for (const script of [path.join(runnerDir, 'index.js'), path.join(dir, 'linked', 'runner', 'index.js')]) {
        const res = spawnSync(process.execPath, [script], {
          cwd: path.join(dir, 'my repo'),
          env: { PATH: process.env.PATH ?? '', DEVDIGEST_RESULT_PATH: path.join(dir, 'result.json') },
          encoding: 'utf-8',
          timeout: 30_000,
        });
        // main ran: with no PR context it reports the failure and exits non-zero (never a silent 0)
        expect(res.status, script).not.toBe(0);
        expect(res.stderr, script).toContain('[agent-runner]');
      }
    },
  );
});
