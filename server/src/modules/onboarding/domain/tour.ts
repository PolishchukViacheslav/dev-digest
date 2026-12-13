/**
 * Onboarding tour — assembling the stored tour (pure): the pre-model skeleton precedence, the
 * model-written tour and the deterministic skeleton. Always five sections, in kind order, with
 * the fixed English titles of the contract.
 */
import {
  ONBOARDING_SECTION_TITLES,
  type OnboardingLink,
  type OnboardingSection,
  type OnboardingSkeletonReason,
  type OnboardingTour,
  type Provider,
} from '@devdigest/shared';
import { MAX_BODY_CHARS } from '../constants.js';
import { skeletonSteps } from './commands.js';
import type { SentFacts } from './input.js';
import { criticalRowsOf, type ValidatedTour } from './validate.js';

export type PreModelReason = Extract<
  OnboardingSkeletonReason,
  'clone_missing' | 'index_missing' | 'index_incomplete'
>;

/** `clone_missing` → `index_missing` (no ranked file, or no index) → `index_incomplete` (status ≠ full) → null. */
export function pickPreModelReason(input: {
  clonePresent: boolean;
  rankedCount: number;
  indexStatus: string | null;
}): PreModelReason | null {
  if (!input.clonePresent) return 'clone_missing';
  if (input.rankedCount === 0 || input.indexStatus === null) return 'index_missing';
  if (input.indexStatus !== 'full') return 'index_incomplete';
  return null;
}

export interface ModelTourMeta {
  /** ISO timestamp. */
  generatedAt: string;
  provider: Provider;
  model: string;
}

export interface SkeletonTourMeta {
  /** ISO timestamp. */
  generatedAt: string;
}

const section = (
  kind: OnboardingSection['kind'],
  rest: Partial<Omit<OnboardingSection, 'kind' | 'title'>> = {},
): OnboardingSection => ({
  kind,
  title: ONBOARDING_SECTION_TITLES[kind],
  body: '',
  diagram: null,
  links: [],
  steps: [],
  tasks: [],
  ...rest,
});

const rowsToLinks = (
  paths: readonly string[],
  why: ReadonlyMap<string, string> | null,
): OnboardingLink[] =>
  paths.map((path) => ({ label: path, path, note: why?.get(path) ?? null }));

type TourFacts = Pick<SentFacts, 'repo' | 'rankedFiles' | 'criticalRows' | 'manifests' | 'structure' | 'run'>;

function header(facts: TourFacts): Pick<OnboardingTour, 'indexed_sha' | 'files_indexed'> {
  return { indexed_sha: facts.repo.indexedSha, files_indexed: facts.repo.filesIndexed };
}

/** The tour a validated model answer produces; rows come from the facts, the model only adds why lines. */
export function buildModelTour(
  facts: TourFacts,
  validated: ValidatedTour,
  meta: ModelTourMeta,
): OnboardingTour {
  return {
    sections: [
      section('architecture', {
        body: validated.architecture.body,
        diagram: validated.architecture.diagram,
      }),
      section('critical_paths', {
        links: rowsToLinks(criticalRowsOf(facts), validated.criticalWhy),
      }),
      section('run_locally', { steps: validated.steps }),
      section('reading_path', {
        links: rowsToLinks(
          facts.rankedFiles.map((f) => f.path),
          validated.readingWhy,
        ),
      }),
      section('first_tasks', { tasks: validated.tasks }),
    ],
    ...header(facts),
    generated_at: meta.generatedAt,
    mode: 'model',
    skeleton_reason: null,
    provider: meta.provider,
    model: meta.model,
  };
}

/** Inline code span: backticks and line breaks cannot occur inside it. */
const code = (text: string): string => `\`${text.replace(/[`\r\n]+/g, '')}\``;

function skeletonArchitecture(facts: TourFacts): string {
  const stack =
    facts.manifests.length > 0
      ? facts.manifests.map((m) => {
          const bits = [m.language, m.packageManager].filter((x): x is string => !!x && x !== 'unknown');
          return `- ${code(m.path)}${bits.length > 0 ? ` — ${bits.join(', ')}` : ''}`;
        })
      : ['- No manifest was found.'];
  const rows = (items: ReadonlyArray<{ path: string; files: number }>) =>
    items.map((d) => `- ${code(d.path)} — ${d.files} files`);
  const structure = [
    ...(facts.structure.packages.length > 0 ? ['Packages:', ...rows(facts.structure.packages)] : []),
    ...(facts.structure.dirs.length > 0 ? ['Top-level directories:', ...rows(facts.structure.dirs)] : []),
  ];
  const text = [
    '**Stack**',
    ...stack,
    '',
    '**Structure**',
    ...(structure.length > 0 ? structure : ['- No indexed directories.']),
  ].join('\n');
  return text.length > MAX_BODY_CHARS ? `${text.slice(0, MAX_BODY_CHARS - 1)}…` : text;
}

/** The deterministic tour used when no model text is available. No diagram, no why lines, no tasks. */
export function buildSkeletonTour(
  facts: TourFacts,
  reason: OnboardingSkeletonReason,
  meta: SkeletonTourMeta,
): OnboardingTour {
  return {
    sections: [
      section('architecture', { body: skeletonArchitecture(facts) }),
      section('critical_paths', { links: rowsToLinks(criticalRowsOf(facts), null) }),
      section('run_locally', { steps: skeletonSteps(facts.run) }),
      section('reading_path', {
        links: rowsToLinks(
          facts.rankedFiles.map((f) => f.path),
          null,
        ),
      }),
      section('first_tasks'),
    ],
    ...header(facts),
    generated_at: meta.generatedAt,
    mode: 'skeleton',
    skeleton_reason: reason,
    provider: null,
    model: null,
  };
}
