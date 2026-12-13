/**
 * Onboarding tour — allowed copyable commands (pure). A command is offered for copying only when it
 * is built from facts of the clone AND every repo-controlled name in it (script, Make target,
 * Compose service, package directory) is a plain identifier: `^[A-Za-z0-9][A-Za-z0-9._:/@-]*$`
 * (directories: the same per path segment). Anything else never becomes a command, so no name
 * can carry shell syntax into a user's terminal.
 */
import type { OnboardingRunStep } from '@devdigest/shared';
import { ENV_EXAMPLE_NAMES } from '../constants.js';
import { byteCompare, compareDirs, ROOT_DIR, type RunFacts } from './facts.js';

const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/;
/** Characters that never appear in an allowed command (spec: `;`, `&&`, `|`, `$`, backticks, redirection, newline). */
const FORBIDDEN_CHARS = /[;&|$`<>\r\n\0]/;
const MANAGERS = ['pnpm', 'yarn', 'npm', 'bun'] as const;
type Manager = (typeof MANAGERS)[number];

export interface AllowedCommand {
  cwd: string;
  command: string;
}

export interface AllowedCommands {
  /** Fixed command lines, keyed by `cwd\0command`. */
  exact: ReadonlyMap<string, AllowedCommand>;
  /** Per directory: the Compose services a `docker compose up [-d] <service…>` may name. */
  compose: ReadonlyMap<string, ReadonlySet<string>>;
}

export const isSafeIdentifier = (name: string): boolean => SAFE_IDENTIFIER.test(name);

/** `.` or a directory whose every segment is a safe identifier. */
export function isSafeDir(dir: string): boolean {
  if (dir === ROOT_DIR) return true;
  return dir.split('/').every((segment) => SAFE_IDENTIFIER.test(segment));
}

const keyOf = (cwd: string, command: string): string => `${cwd}\0${command}`;

function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? ROOT_DIR : path.slice(0, i);
}

function baseOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function asManager(value: string): Manager | null {
  return (MANAGERS as readonly string[]).includes(value) ? (value as Manager) : null;
}

const INSTALL_FORMS: Record<Manager, readonly string[]> = {
  pnpm: ['pnpm install'],
  yarn: ['yarn install', 'yarn'],
  bun: ['bun install'],
  npm: ['npm install', 'npm ci'],
};

interface DirFacts {
  managers: Manager[];
  scripts: string[];
  compose: string[][];
  makeTargets: string[];
  envExamples: string[];
}

/** Group the run facts by directory, dropping every directory and name that is not shell-safe. */
function groupByDir(run: RunFacts): Map<string, DirFacts> {
  const dirs = new Map<string, DirFacts>();
  const at = (dir: string): DirFacts | null => {
    if (!isSafeDir(dir)) return null;
    let entry = dirs.get(dir);
    if (!entry) {
      entry = { managers: [], scripts: [], compose: [], makeTargets: [], envExamples: [] };
      dirs.set(dir, entry);
    }
    return entry;
  };
  for (const lock of run.lockfiles) {
    const manager = asManager(lock.manager);
    const entry = manager ? at(dirOf(lock.path)) : null;
    if (entry && manager && !entry.managers.includes(manager)) entry.managers.push(manager);
  }
  for (const script of run.scripts) {
    const entry = isSafeIdentifier(script.name) ? at(script.dir) : null;
    if (entry && !entry.scripts.includes(script.name)) entry.scripts.push(script.name);
  }
  for (const file of run.compose) {
    at(file.dir)?.compose.push(file.services.filter(isSafeIdentifier));
  }
  for (const file of run.makefiles) {
    const entry = at(file.dir);
    if (entry) entry.makeTargets.push(...file.targets.filter(isSafeIdentifier));
  }
  for (const path of run.envExamples) {
    const name = baseOf(path);
    // Only the fixed example names we probe for: they start with a dot, so they are not "identifiers".
    if (!(ENV_EXAMPLE_NAMES as readonly string[]).includes(name)) continue;
    const entry = at(dirOf(path));
    if (entry && !entry.envExamples.includes(name)) entry.envExamples.push(name);
  }
  return dirs;
}

/** The manager that runs scripts in a directory: its first lockfile's manager, else npm. */
const scriptManager = (entry: DirFacts): Manager => entry.managers[0] ?? 'npm';

/** Every command line a model step may match (spec "Allowed command forms"). */
export function allowedCommands(run: RunFacts): AllowedCommands {
  const exact = new Map<string, AllowedCommand>();
  const compose = new Map<string, Set<string>>();
  const add = (cwd: string, command: string) => exact.set(keyOf(cwd, command), { cwd, command });

  for (const [dir, entry] of groupByDir(run)) {
    for (const manager of entry.managers) {
      for (const form of INSTALL_FORMS[manager]) add(dir, form);
    }
    const pm = scriptManager(entry);
    for (const script of entry.scripts) {
      add(dir, `${pm} run ${script}`);
      if (pm !== 'npm') add(dir, `${pm} ${script}`);
      else if (script === 'start' || script === 'test') add(dir, `npm ${script}`);
    }
    if (entry.compose.length > 0) {
      add(dir, 'docker compose up');
      add(dir, 'docker compose up -d');
      compose.set(dir, new Set(entry.compose.flat()));
    }
    for (const target of entry.makeTargets) add(dir, `make ${target}`);
    for (const example of entry.envExamples) add(dir, `cp ${example} .env`);
  }
  return { exact, compose };
}

function normaliseCwd(raw: string): string {
  let cwd = raw.trim().replace(/\\/g, '/');
  if (cwd.startsWith('./')) cwd = cwd.slice(2);
  cwd = cwd.replace(/\/+$/, '');
  return cwd === '' ? ROOT_DIR : cwd;
}

/**
 * The allowed command a model step equals, or null. Whitespace runs collapse first; any shell
 * metacharacter or a newline matches nothing. The returned command is the collapsed text.
 */
export function matchStep(
  step: { command: string; cwd: string },
  allowed: AllowedCommands,
): AllowedCommand | null {
  if (FORBIDDEN_CHARS.test(step.command)) return null;
  const cwd = normaliseCwd(step.cwd);
  const command = step.command.trim().replace(/\s+/g, ' ');
  const hit = allowed.exact.get(keyOf(cwd, command));
  if (hit) return hit;

  const services = allowed.compose.get(cwd);
  if (services && command.startsWith('docker compose up ')) {
    const tokens = command.split(' ').slice(3);
    const named = tokens[0] === '-d' ? tokens.slice(1) : tokens;
    if (named.length > 0 && named.every((name) => services.has(name))) return { cwd, command };
  }
  return null;
}

/**
 * Skeleton run steps (≤ `limit`), category first: install, env, Compose, then dev and start;
 * package directories in byte order (root first) inside each category. Every step is checked
 * against `allowedCommands`, so a skeleton never offers more than a model could.
 */
export function skeletonSteps(run: RunFacts, limit = 10): OnboardingRunStep[] {
  const allowed = allowedCommands(run);
  const dirs = groupByDir(run);
  const order = [...dirs.keys()].sort(compareDirs);
  const categories: Array<Array<{ cwd: string; command: string }>> = [[], [], [], []];

  for (const dir of order) {
    const entry = dirs.get(dir);
    if (!entry) continue;
    const manager = entry.managers[0];
    if (manager) categories[0]?.push({ cwd: dir, command: INSTALL_FORMS[manager][0] ?? '' });
    const example = [...entry.envExamples].sort(byteCompare)[0];
    if (example) categories[1]?.push({ cwd: dir, command: `cp ${example} .env` });
    if (entry.compose.length > 0) categories[2]?.push({ cwd: dir, command: 'docker compose up -d' });
    for (const script of ['dev', 'start']) {
      if (entry.scripts.includes(script)) {
        categories[3]?.push({ cwd: dir, command: `${scriptManager(entry)} run ${script}` });
      }
    }
  }

  const steps: OnboardingRunStep[] = [];
  for (const candidate of categories.flat()) {
    if (steps.length >= limit) break;
    const hit = matchStep(candidate, allowed);
    if (hit) steps.push({ command: hit.command, cwd: hit.cwd, note: null });
  }
  return steps;
}
