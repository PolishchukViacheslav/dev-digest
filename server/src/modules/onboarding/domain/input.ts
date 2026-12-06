/**
 * Onboarding tour — model input (pure). Sections S1–S9 in a fixed order, every untrusted fact
 * inside one `wrapUntrusted` block, trimmed to the budget in the fixed order T1 → T4. The same
 * facts always give byte-identical messages: `factsMs` (and anything else that varies between
 * runs) never reaches the prompt.
 */
import type { ChatMessage } from '@devdigest/shared';
import { estimateTokens, wrapUntrusted } from '../../../platform/prompt.js';
import { ONBOARDING_BUDGET_TOKENS } from '../constants.js';
import type { LocatedValue, ManifestFact, OnboardingFacts, RankedFileFact } from './facts.js';
import { ONBOARDING_SYSTEM } from './prompt.js';

/** The facts as rendered into the prompt (after trimming): what validation and commands read. */
export type SentFacts = Omit<OnboardingFacts, 'factsMs'>;

export type TrimStep = 'T1' | 'T2' | 'T3' | 'T4';

export interface OnboardingModelInput {
  messages: ChatMessage[];
  estTokens: number;
  /** Trim steps applied, in the order they were first applied. */
  trimSteps: TrimStep[];
  /** Still over budget after T4 (the service stores skeleton `input_over_budget`, no model request). */
  overBudget: boolean;
  /** The trimmed facts that were rendered. */
  sent: SentFacts;
}

const TRUNCATED = '\n[truncated]';
const NONE = 'none';

interface TrimState {
  /** Ranked files (from the lowest-ranked) whose signatures were removed. */
  signatureFiles: number;
  /** Manifests (from the last) whose dependency names were removed. */
  dependencyManifests: number;
  cronsDropped: number;
  endpointsDropped: number;
  readme: { kind: 'full' } | { kind: 'cut'; keep: number } | { kind: 'removed' };
}

const initialState = (): TrimState => ({
  signatureFiles: 0,
  dependencyManifests: 0,
  cronsDropped: 0,
  endpointsDropped: 0,
  readme: { kind: 'full' },
});

// ---- Facts as sent -------------------------------------------------------------

function applyTrim(base: SentFacts, s: TrimState): SentFacts {
  const files = base.rankedFiles.length;
  const manifests = base.manifests.length;
  const rankedFiles: RankedFileFact[] = base.rankedFiles.map((f, i) =>
    i >= files - s.signatureFiles ? { ...f, signatures: [] } : f,
  );
  const trimmedManifests: ManifestFact[] = base.manifests.map((m, i) =>
    i >= manifests - s.dependencyManifests && m.dependencies !== null ? { ...m, dependencies: [] } : m,
  );
  const readme =
    base.readme === null || s.readme.kind === 'removed'
      ? null
      : s.readme.kind === 'cut'
        ? base.readme.slice(0, s.readme.keep) + TRUNCATED
        : base.readme;
  return {
    ...base,
    rankedFiles,
    manifests: trimmedManifests,
    endpoints: base.endpoints.slice(0, base.endpoints.length - s.endpointsDropped),
    crons: base.crons.slice(0, base.crons.length - s.cronsDropped),
    readme,
  };
}

// ---- Rendering -----------------------------------------------------------------

const list = (lines: string[]): string => (lines.length > 0 ? lines.join('\n') : NONE);

function renderManifest(m: ManifestFact, trimmed: boolean): string {
  const deps =
    m.dependencies === null
      ? 'dependencies not read'
      : trimmed
        ? 'dependencies omitted (budget)'
        : m.dependencies.length > 0
          ? m.dependencies.join(', ')
          : 'no dependencies';
  return `- ${m.path} | ${m.kind} | package manager: ${m.packageManager ?? NONE} | language: ${m.language} | ${deps}`;
}

function renderLocated(label: string, rows: LocatedValue[]): string {
  return `${label}:\n${list(rows.map((r) => `- ${r.value} (${r.file})`))}`;
}

function renderRun(run: SentFacts['run']): string {
  return [
    'scripts:',
    list(run.scripts.map((s) => `- ${s.dir} | ${s.name} | ${s.command}`)),
    'compose:',
    list(run.compose.map((c) => `- ${c.dir} | ${c.file} | services: ${c.services.join(', ')}`)),
    'makefiles:',
    list(run.makefiles.map((m) => `- ${m.dir} | ${m.file} | targets: ${m.targets.join(', ')}`)),
    'env examples:',
    list(run.envExamples.map((p) => `- ${p}`)),
    'lockfiles:',
    list(run.lockfiles.map((l) => `- ${l.path} | ${l.manager}`)),
  ].join('\n');
}

function render(
  base: SentFacts,
  s: TrimState,
): { messages: ChatMessage[]; chars: number; sent: SentFacts } {
  const sent = applyTrim(base, s);
  const manifestCount = sent.manifests.length;
  const parts = [
    `## S2 Repository\n${wrapUntrusted(
      'repo',
      [
        `repository: ${sent.repo.fullName}`,
        `default branch: ${sent.repo.defaultBranch}`,
        `indexed sha: ${sent.repo.indexedSha ?? NONE}`,
        `index status: ${sent.repo.indexStatus}`,
        `files indexed: ${sent.repo.filesIndexed}`,
      ].join('\n'),
    )}`,
    `## S3 Stack\n${wrapUntrusted(
      'stack',
      list(
        sent.manifests.map((m, i) => renderManifest(m, i >= manifestCount - s.dependencyManifests)),
      ),
    )}`,
    `## S4 Structure\n${wrapUntrusted(
      'structure',
      [
        'top-level directories:',
        list(sent.structure.dirs.map((d) => `- ${d.path}: ${d.files} files`)),
        'packages:',
        list(sent.structure.packages.map((d) => `- ${d.path}: ${d.files} files`)),
      ].join('\n'),
    )}`,
    `## S5 Ranked files\n${wrapUntrusted(
      'ranked-files',
      list(
        sent.rankedFiles.flatMap((f, i) => [
          `${i + 1}. ${f.path} (rank ${f.rank})`,
          ...f.signatures.map((sig) => `   - ${sig}`),
        ]),
      ),
    )}`,
    `## S6 Critical paths\n${wrapUntrusted('critical-paths', list(sent.chains.map((c) => c.join(' → '))))}`,
    `## S7 Endpoints and crons\n${wrapUntrusted(
      'endpoints-crons',
      [renderLocated('endpoints', sent.endpoints), renderLocated('crons', sent.crons)].join('\n'),
    )}`,
    `## S8 Run facts\n${wrapUntrusted('run-facts', renderRun(sent.run))}`,
    `## S9 README\n${wrapUntrusted('readme', sent.readme ?? NONE)}`,
  ];
  const messages: ChatMessage[] = [
    { role: 'system', content: ONBOARDING_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
  return { messages, chars: messages.reduce((n, m) => n + m.content.length, 0), sent };
}

// ---- Public entry --------------------------------------------------------------

/**
 * Assemble S1–S9 and trim in the fixed order T1 → T4, re-rendering after every step:
 * T1 signatures (lowest-ranked file first), T2 dependency names (last manifest first),
 * T3 crons then endpoints (from the end), T4 the README (cut with "[truncated]", else removed).
 */
export function buildOnboardingInput(facts: SentFacts): OnboardingModelInput {
  // Strip anything that is not a prompt fact (a full `OnboardingFacts` carries `factsMs`).
  const { factsMs: _factsMs, ...base } = facts as SentFacts & { factsMs?: number };
  const limitChars = ONBOARDING_BUDGET_TOKENS * 4;
  const steps: TrimStep[] = [];
  const note = (step: TrimStep) => {
    if (!steps.includes(step)) steps.push(step);
  };

  let state = initialState();
  let cur = render(base, state);
  const over = () => cur.chars > limitChars;
  const apply = (step: TrimStep, next: TrimState) => {
    state = next;
    note(step);
    cur = render(base, state);
  };

  // T1: signatures, starting with the lowest-ranked file
  while (over() && state.signatureFiles < base.rankedFiles.length) {
    apply('T1', { ...state, signatureFiles: state.signatureFiles + 1 });
  }
  // T2: dependency names, starting with the last manifest
  while (over() && state.dependencyManifests < base.manifests.length) {
    apply('T2', { ...state, dependencyManifests: state.dependencyManifests + 1 });
  }
  // T3: crons, then endpoints from the end of their order
  while (over() && state.cronsDropped < base.crons.length) {
    apply('T3', { ...state, cronsDropped: state.cronsDropped + 1 });
  }
  while (over() && state.endpointsDropped < base.endpoints.length) {
    apply('T3', { ...state, endpointsDropped: state.endpointsDropped + 1 });
  }
  // T4: cut the README to the room left, or remove it
  if (over() && base.readme !== null) {
    const empty = render(base, { ...state, readme: { kind: 'cut', keep: 0 } });
    if (empty.chars > limitChars) {
      apply('T4', { ...state, readme: { kind: 'removed' } });
    } else {
      let keep = limitChars - empty.chars;
      let next: TrimState = { ...state, readme: { kind: 'cut', keep } };
      let r = render(base, next);
      while (r.chars > limitChars && keep > 0) {
        keep = Math.max(0, keep - (r.chars - limitChars));
        next = { ...state, readme: { kind: 'cut', keep } };
        r = render(base, next);
      }
      apply('T4', next);
    }
  }

  return {
    messages: cur.messages,
    estTokens: estimateTokens(cur.messages.map((m) => m.content).join('')),
    trimSteps: steps,
    overBudget: over(),
    sent: cur.sent,
  };
}
