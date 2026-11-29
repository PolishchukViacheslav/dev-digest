#!/usr/bin/env node
// pr-self-review step 2: dependency-cruiser on the changed server/src files → <dir>/depcruise.json.
//
//   node depcruise.mjs --manifest <dir>/manifest.json
//
// Same rules and baseline as `pnpm arch:check` and the onion PostToolUse hook (--ignore-known, so legacy
// edges never count). No server/node_modules → { available: false } and no findings: tooling never blocks.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mapDepcruiseViolations } from './lib.mjs';
import { contentReader, parseArgs, readJson, writeFile } from './io.mjs';

function run(manifest) {
  const serverFiles = manifest.files.filter((f) => f.skills.includes('onion-architecture')).map((f) => f.path);
  if (!serverFiles.length) return { available: true, ran: false, findings: [] };

  const server = join(manifest.root, 'server');
  const bin = join(server, 'node_modules', '.bin', 'depcruise');
  if (!existsSync(bin)) return { available: false, ran: false, reason: 'server/node_modules is not installed (pnpm install in server/)', findings: [] };

  const rel = serverFiles.map((p) => p.slice('server/'.length)).filter((p) => existsSync(join(server, p)));
  if (!rel.length) return { available: true, ran: false, findings: [] };
  const r = spawnSync(bin, [...rel, '--config', '.dependency-cruiser.cjs', '--ignore-known', '--max-depth', '1', '--output-type', 'json'], {
    cwd: server,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  let json;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    const why = (r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0];
    return { available: false, ran: false, reason: `depcruise failed: ${why}`, findings: [] };
  }

  let comments = {};
  try {
    const config = createRequire(import.meta.url)(join(server, '.dependency-cruiser.cjs'));
    comments = Object.fromEntries((config.forbidden ?? []).map((rule) => [rule.name, String(rule.comment ?? '').replace(/\s+/g, ' ').trim()]));
  } catch {
    comments = {};
  }
  const findings = mapDepcruiseViolations(json, serverFiles, contentReader(manifest.mode, manifest.root), comments);
  return { available: true, ran: true, files: rel.length, findings };
}

try {
  const args = parseArgs(process.argv.slice(2), ['manifest']);
  if (!args.manifest) throw new Error('usage: depcruise.mjs --manifest <dir>/manifest.json');
  const manifest = readJson(args.manifest);
  const result = run(manifest);
  writeFile(join(manifest.dir, 'depcruise.json'), `${JSON.stringify(result, null, 2)}\n`);
  const crit = result.findings.filter((f) => f.severity === 'CRITICAL').length;
  const state = result.available === false ? `unavailable — ${result.reason}` : result.ran ? `${result.findings.length} new violation(s), ${crit} CRITICAL` : 'no server files';
  process.stderr.write(`pr-self-review: dependency-cruiser: ${state}\n`);
} catch (err) {
  process.stderr.write(`depcruise.mjs: ${err.message}\n`);
  process.exit(2);
}
