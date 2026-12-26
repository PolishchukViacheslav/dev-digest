import type { MemoryPulled, PromptAssembly, RunTrace } from '@devdigest/shared';
import { redactSecrets } from '../../../platform/redact.js';

/**
 * Pure mapping of what the review engine reports (prompt sections, per-call usage, findings the
 * grounding gate dropped) onto the optional run-trace fields, plus redaction of the stored prompt
 * blocks (MAR-AC22, MAR-AC24). The input shapes are structural so this module needs no engine import.
 */

export interface SectionStat {
  section: string;
  estTokens: number;
}

export interface CallUsage {
  label: string;
  tokensIn: number;
  tokensOut: number;
  /** Null = unknown price. */
  costUsd: number | null;
  ms: number;
}

export interface DroppedFinding {
  finding: { title: string; file: string; start_line: number; end_line: number };
  reason: string;
}

/**
 * Which stored prompt block each engine section belongs to. The fixed guard and policy texts
 * ride in the system message; the task line, the intent and the diff are part of the user message.
 */
const BLOCK_OF_SECTION: Readonly<Record<string, string>> = {
  system: 'system',
  injection_guard: 'system',
  scope_policy: 'system',
  project_context_policy: 'system',
  skills: 'skills',
  memory: 'memory',
  specs: 'specs',
  repo_map: 'repo_map',
  callers: 'callers',
  pr_description: 'pr_description',
  task: 'user',
  intent: 'user',
  diff: 'user',
};

/** Estimated tokens per stored prompt block; blocks that were not rendered are absent. */
export function promptTokens(sections: readonly SectionStat[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sections) {
    const block = BLOCK_OF_SECTION[s.section] ?? 'user';
    out[block] = (out[block] ?? 0) + Math.max(0, Math.round(s.estTokens));
  }
  return out;
}

/** One trace entry per model call. */
export function traceCalls(calls: readonly CallUsage[]): NonNullable<RunTrace['calls']> {
  return calls.map((c) => ({
    label: c.label,
    tokens_in: Math.max(0, Math.round(c.tokensIn)),
    tokens_out: Math.max(0, Math.round(c.tokensOut)),
    cost_usd: c.costUsd,
    ms: Math.max(0, Math.round(c.ms)),
  }));
}

/** The findings the grounding gate dropped, each with its reason. */
export function traceGroundingDropped(dropped: readonly DroppedFinding[]): NonNullable<RunTrace['grounding_dropped']> {
  return dropped.map((d) => ({
    title: d.finding.title,
    file: d.finding.file,
    start_line: d.finding.start_line,
    end_line: d.finding.end_line,
    reason: d.reason,
  }));
}

const redactOpt = (v: string | null | undefined): string | null | undefined =>
  v == null ? v : redactSecrets(v);

/** Redact every text field of the stored prompt assembly. What is sent to the model is not touched. */
export function redactAssembly(a: PromptAssembly): PromptAssembly {
  return {
    system: redactSecrets(a.system),
    skills: redactOpt(a.skills),
    memory: redactOpt(a.memory),
    specs: redactOpt(a.specs),
    callers: redactOpt(a.callers),
    repo_map: redactOpt(a.repo_map),
    pr_description: redactOpt(a.pr_description),
    user: redactSecrets(a.user),
  };
}

/** The prompt line for one pulled memory entry: `[kind · scope] content`. */
export function memoryLine(m: MemoryPulled): string {
  return `[${m.kind ?? 'memory'} · ${m.scope ?? 'repo'}] ${m.text}`;
}
