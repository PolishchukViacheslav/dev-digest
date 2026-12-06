/**
 * Onboarding tour — validation of a schema-valid model answer (pure). Paths are matched against
 * the facts as SENT (post-trim), commands against the forms those same facts allow, and every
 * text is cut to its payload cap. Nothing is re-asked: invented items are dropped and counted.
 */
import type { OnboardingRunStep, OnboardingTask } from '@devdigest/shared';
import {
  MAX_BODY_CHARS,
  MAX_CRITICAL_ROWS,
  MAX_DIAGRAM_CHARS,
  MAX_NOTE_CHARS,
  MAX_RUN_STEPS,
  MAX_TASK_DETAIL_CHARS,
  MAX_TASK_FILES,
  MAX_TASK_TITLE_CHARS,
  MAX_TASKS,
  MAX_WHY_CHARS,
} from '../constants.js';
import type { OnboardingAnswer } from './answer.js';
import { allowedCommands, matchStep } from './commands.js';
import type { SentFacts } from './input.js';

export interface ValidatedTour {
  architecture: { body: string; diagram: string | null };
  /** why line by critical-path row (only rows of that section; first one wins). */
  criticalWhy: ReadonlyMap<string, string>;
  readingWhy: ReadonlyMap<string, string>;
  steps: OnboardingRunStep[];
  tasks: OnboardingTask[];
  dropped: { why: number; links: number; tasks: number; steps: number };
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Critical-path rows the tour shows (the distinct chain files, ≤ 9). */
export const criticalRowsOf = (facts: Pick<SentFacts, 'criticalRows'>): string[] =>
  facts.criticalRows.slice(0, MAX_CRITICAL_ROWS);

/**
 * Normalise a model path: trim, strip surrounding backticks and quotes, `\` → `/`, one leading
 * `./` or `/`, a trailing `:n` or `:n-m`. An empty path or one with a `..` segment matches nothing.
 * The match itself is exact and case-sensitive (the caller looks it up).
 */
export function normalisePath(raw: string): string | null {
  let p = raw.trim().replace(/^[`'"]+|[`'"]+$/g, '').trim();
  p = p.replace(/\\/g, '/');
  if (p.startsWith('./')) p = p.slice(2);
  else if (p.startsWith('/')) p = p.slice(1);
  p = p.replace(/:\d+(?:-\d+)?$/, '');
  if (p === '' || p.split('/').includes('..')) return null;
  return p;
}

/** Every repo-relative file path present in the facts as sent. */
export function knownPaths(sent: SentFacts): Set<string> {
  const known = new Set<string>();
  for (const m of sent.manifests) known.add(m.path);
  for (const f of sent.rankedFiles) known.add(f.path);
  for (const chain of sent.chains) for (const file of chain) known.add(file);
  for (const e of sent.endpoints) known.add(e.file);
  for (const c of sent.crons) known.add(c.file);
  for (const c of sent.run.compose) known.add(c.file);
  for (const m of sent.run.makefiles) known.add(m.file);
  for (const p of sent.run.envExamples) known.add(p);
  for (const l of sent.run.lockfiles) known.add(l.path);
  return known;
}

function attachWhy(
  entries: ReadonlyArray<{ path: string; why: string }>,
  rows: ReadonlySet<string>,
): { map: Map<string, string>; dropped: number } {
  const map = new Map<string, string>();
  let dropped = 0;
  for (const entry of entries) {
    const path = normalisePath(entry.path);
    const why = clip(collapse(entry.why), MAX_WHY_CHARS);
    if (path === null || !rows.has(path) || why === '' || map.has(path)) {
      dropped++;
      continue;
    }
    map.set(path, why);
  }
  return { map, dropped };
}

/**
 * Throws when the architecture body is empty after trimming (the caller treats that as an
 * invalid answer); everything else is normalised, cut or dropped.
 */
export function validateAnswer(answer: OnboardingAnswer, sent: SentFacts): ValidatedTour {
  const known = knownPaths(sent);
  const dropped = { why: 0, links: 0, tasks: 0, steps: 0 };

  const body = clip(answer.architecture.body.trim(), MAX_BODY_CHARS);
  if (body === '') throw new Error('onboarding answer has an empty architecture body');
  const rawDiagram = answer.architecture.diagram?.trim() ?? '';
  const diagram = rawDiagram === '' ? null : rawDiagram.slice(0, MAX_DIAGRAM_CHARS);

  const critical = attachWhy(answer.critical_paths, new Set(criticalRowsOf(sent)));
  const reading = attachWhy(answer.reading_path, new Set(sent.rankedFiles.map((f) => f.path)));
  dropped.why = critical.dropped + reading.dropped;

  // First tasks: filter files, drop empty tasks, keep ≤ 5 in model order.
  const tasks: OnboardingTask[] = [];
  for (const task of answer.first_tasks) {
    const files: string[] = [];
    for (const raw of task.files) {
      const path = normalisePath(raw);
      if (path === null || !known.has(path) || files.includes(path)) {
        dropped.links++;
        continue;
      }
      files.push(path);
    }
    const title = clip(collapse(task.title), MAX_TASK_TITLE_CHARS);
    if (title === '' || files.length === 0) {
      dropped.tasks++;
      continue;
    }
    if (tasks.length >= MAX_TASKS) {
      dropped.tasks++;
      continue;
    }
    dropped.links += Math.max(0, files.length - MAX_TASK_FILES);
    tasks.push({
      title,
      detail: clip(collapse(task.detail), MAX_TASK_DETAIL_CHARS),
      files: files.slice(0, MAX_TASK_FILES),
    });
  }

  // Run steps: only allowed forms, deduplicated, ≤ 10.
  const allowed = allowedCommands(sent.run);
  const steps: OnboardingRunStep[] = [];
  const seen = new Set<string>();
  for (const step of answer.run_locally) {
    const hit = matchStep(step, allowed);
    const key = hit ? `${hit.cwd}\0${hit.command}` : null;
    if (!hit || key === null || seen.has(key) || steps.length >= MAX_RUN_STEPS) {
      dropped.steps++;
      continue;
    }
    seen.add(key);
    const note = step.note === null ? '' : clip(collapse(step.note), MAX_NOTE_CHARS);
    steps.push({ command: hit.command, cwd: hit.cwd, note: note === '' ? null : note });
  }

  return {
    architecture: { body, diagram },
    criticalWhy: critical.map,
    readingWhy: reading.map,
    steps,
    tasks,
    dropped,
  };
}
