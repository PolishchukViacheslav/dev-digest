/**
 * Gathers the onboarding facts: reads the repo-intel index through the `OnboardingIndex` port and
 * a fixed list of files from the clone through `OnboardingCloneReader`, then hands everything to the
 * pure derivations in `domain/facts.ts`. Targeted reads only — no clone walk, no source files;
 * lockfiles and env examples are checked for presence and never read. A failed read omits that
 * fact; no clone means index facts only.
 */
import {
  COMPOSE_NAMES,
  ENV_EXAMPLE_NAMES,
  LOCKFILES,
  MAKEFILE_NAME,
  MANIFEST_NAMES,
  MAX_COMPOSE_SERVICES,
  MAX_DEPENDENCY_NAMES,
  MAX_MAKEFILE_TARGETS,
  MAX_MANIFESTS,
  MAX_PROBED_DIRS,
  README_NAME,
} from '../constants.js';
import {
  buildStructure,
  byteCompare,
  candidateDirs,
  compareDirs,
  deriveChains,
  joinPath,
  languageFor,
  selectEndpointsAndCrons,
  selectPackageDirs,
  selectReadingPath,
  selectScripts,
  selectSignatures,
  type ComposeFact,
  type IndexStatusFact,
  type LockfileFact,
  type MakefileFact,
  type ManifestFact,
  type OnboardingFacts,
  type ScriptFact,
} from '../domain/facts.js';
import {
  parseComposeServices,
  parseGoMod,
  parseMakefileTargets,
  parsePackageJson,
  parsePyproject,
  parseRequirements,
  readmeFirstSection,
} from '../domain/manifests.js';
import type { OnboardingCloneReader, OnboardingIndex } from '../ports.js';

export interface CollectRepo {
  id: string;
  fullName: string;
  defaultBranch: string;
  clonePath: string | null;
}

export interface CollectDeps {
  index: OnboardingIndex;
  clone: OnboardingCloneReader;
  /** Clock for `factsMs`; injectable so tests can compare facts for equality. */
  now?: () => number;
}

const KNOWN_STATUSES: readonly IndexStatusFact[] = ['full', 'partial', 'degraded', 'failed'];

export async function collectFacts(repo: CollectRepo, deps: CollectDeps): Promise<OnboardingFacts> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const { index, clone } = deps;

  const state = await index.getIndexState(repo.id);
  const ranked = await index.getRankedFiles(repo.id);
  const paths = ranked.map((r) => r.path);
  const rankOf = new Map(ranked.map((r) => [r.path, r.rank]));

  const reading = selectReadingPath(ranked);
  const symbols = reading.length > 0
    ? await index.getSymbolsInFiles(repo.id, reading.map((r) => r.path))
    : [];
  const rankedFiles = reading.map((r) => ({
    path: r.path,
    rank: r.rank,
    signatures: selectSignatures(symbols.filter((s) => s.file === r.path)),
  }));

  const { chains, criticalRows } = deriveChains(await index.getCriticalPaths(repo.id));
  const { endpoints, crons } = selectEndpointsAndCrons(await index.getRepoFileFacts(repo.id), rankOf);

  const clonePresent = repo.clonePath !== null && (await clone.exists(repo.clonePath));
  const fromClone =
    clonePresent && repo.clonePath !== null
      ? await readClone(repo.clonePath, paths, clone)
      : emptyCloneFacts();

  return {
    repo: {
      fullName: repo.fullName,
      defaultBranch: repo.defaultBranch,
      indexedSha: state.lastIndexedSha ? state.lastIndexedSha : null,
      indexStatus: KNOWN_STATUSES.includes(state.status as IndexStatusFact)
        ? (state.status as IndexStatusFact)
        : 'failed',
      filesIndexed: state.filesIndexed,
    },
    clonePresent,
    rankedFiles,
    chains,
    criticalRows,
    endpoints,
    crons,
    structure: buildStructure(paths, fromClone.packageDirs),
    manifests: fromClone.manifests,
    run: fromClone.run,
    readme: fromClone.readme,
    factsMs: Math.max(0, now() - startedAt),
  };
}

interface CloneFacts {
  packageDirs: string[];
  manifests: ManifestFact[];
  run: OnboardingFacts['run'];
  readme: string | null;
}

function emptyCloneFacts(): CloneFacts {
  return {
    packageDirs: [],
    manifests: [],
    run: { scripts: [], compose: [], makefiles: [], envExamples: [], lockfiles: [] },
    readme: null,
  };
}

async function readClone(
  clonePath: string,
  paths: readonly string[],
  clone: OnboardingCloneReader,
): Promise<CloneFacts> {
  // Which candidate directories (any depth) hold a manifest? Presence checks only.
  const holders = new Map<string, string[]>();
  for (const dir of candidateDirs(paths, MAX_PROBED_DIRS)) {
    const found: string[] = [];
    for (const name of MANIFEST_NAMES) {
      if (await clone.isFile(clonePath, joinPath(dir, name))) found.push(name);
    }
    if (found.length > 0) holders.set(dir, found);
  }
  const scanDirs = selectPackageDirs(holders.keys(), paths).sort(compareDirs);

  const manifests: ManifestFact[] = [];
  const allScripts: ScriptFact[] = [];
  const compose: ComposeFact[] = [];
  const makefiles: MakefileFact[] = [];
  const envExamples: string[] = [];
  const lockfiles: LockfileFact[] = [];
  const manifestDirs = new Set<string>();

  for (const dir of scanDirs) {
    const dirLockfiles: LockfileFact[] = [];
    for (const lock of LOCKFILES) {
      const path = joinPath(dir, lock.name);
      if (await clone.isFile(clonePath, path)) dirLockfiles.push({ path, manager: lock.manager });
    }
    lockfiles.push(...dirLockfiles);
    for (const name of ENV_EXAMPLE_NAMES) {
      const path = joinPath(dir, name);
      if (await clone.isFile(clonePath, path)) envExamples.push(path);
    }

    for (const kind of holders.get(dir) ?? []) {
      const path = joinPath(dir, kind);
      const text = await clone.read(clonePath, path);
      if (text === null) continue; // failed read: omit this manifest only
      let dependencies: string[] | null = null;
      if (kind === 'package.json') {
        const pkg = parsePackageJson(text);
        if (pkg) {
          dependencies = pkg.dependencies;
          for (const s of pkg.scripts) allScripts.push({ dir, name: s.name, command: s.command });
        }
      } else if (kind === 'go.mod') dependencies = parseGoMod(text);
      else if (kind === 'requirements.txt') dependencies = parseRequirements(text);
      else if (kind === 'pyproject.toml') dependencies = parsePyproject(text);
      manifestDirs.add(dir);
      manifests.push({
        path,
        kind,
        packageManager: kind === 'package.json' ? (dirLockfiles[0]?.manager ?? null) : null,
        language: languageFor(kind, dependencies),
        dependencies: dependencies ? dependencies.slice(0, MAX_DEPENDENCY_NAMES) : null,
      });
    }

    for (const name of COMPOSE_NAMES) {
      const path = joinPath(dir, name);
      const text = await clone.read(clonePath, path);
      if (text === null) continue;
      const services = parseComposeServices(text).slice(0, MAX_COMPOSE_SERVICES);
      if (services.length > 0) compose.push({ dir, file: path, services });
    }

    const makePath = joinPath(dir, MAKEFILE_NAME);
    const makeText = await clone.read(clonePath, makePath);
    if (makeText !== null) {
      const targets = parseMakefileTargets(makeText).slice(0, MAX_MAKEFILE_TARGETS);
      if (targets.length > 0) makefiles.push({ dir, file: makePath, targets });
    }
  }

  const readmeText = await clone.read(clonePath, README_NAME);

  return {
    packageDirs: [...manifestDirs],
    manifests: manifests.sort((a, b) => byteCompare(a.path, b.path)).slice(0, MAX_MANIFESTS),
    run: { scripts: selectScripts(allScripts), compose, makefiles, envExamples, lockfiles },
    readme: readmeText === null ? null : readmeFirstSection(readmeText),
  };
}

