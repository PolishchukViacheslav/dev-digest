import type {
  Finding,
  LLMProvider,
  PromptAssembly,
  Review,
  RunEventKind,
  UnifiedDiff,
} from '@devdigest/shared';
import { Review as ReviewSchema } from '@devdigest/shared';
import { assemblePrompt, type PromptIntent, type PromptSectionStat, type SpecDoc } from '../prompt.js';
import { groundFindings, groundingSummary } from '../grounding.js';
import { reduceReviews, scoreFromFindings, sliceDiff } from './reduce.js';
import { ScopedReviewSchema, applyScopeGate } from './scope.js';
import { runCost } from '../llm/cost.js';

/**
 * reviewPullRequest — the review engine entry point.
 *
 * given (diff + resolved agent inputs + injected LLM) → grounded Review.
 *
 * This is the pure core lifted out of the server's `ReviewService.runOneAgent`:
 * assemble prompt → single-pass OR map-reduce per file → reduce → SHARED
 * citation-grounding gate. It performs NO I/O beyond the injected LLM provider
 * (no DB, GitHub, fs, memory retrieval, intent, or persistence) — those stay in
 * the caller (server persists + streams SSE; runner posts + writes an artifact).
 *
 * Skill bodies / memory / specs are RESOLVED strings here: the caller turns
 * AgentManifest skill slugs into bodies (DB in the studio, fs in the runner).
 */

/** Default map-reduce threshold (matches the server's FILE_MAP_THRESHOLD_LINES). */
export const DEFAULT_MAP_THRESHOLD_LINES = 400;
/** Default structured-output reprompt retries (matches REVIEW_MAX_RETRIES). */
export const DEFAULT_REVIEW_MAX_RETRIES = 2;

export type ReviewStrategy = 'auto' | 'single-pass' | 'map-reduce';
export type ReviewMode = 'single-pass' | 'map-reduce';

/**
 * Optional structured logger injected by the caller (pino-like; structural so
 * the engine imports nothing). Lines carry prompt STRUCTURE only — sections,
 * lengths, token estimates, model, tokens, cost — never diff or PR text.
 * `verbose` is present only when the caller enabled local verbose logging and
 * receives trusted text only.
 */
export interface ReviewLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  verbose?(obj: Record<string, unknown>, msg: string): void;
}

/** Progress event emitted during a review (server → SSE bus, runner → log). */
export interface ReviewEvent {
  kind: RunEventKind;
  msg: string;
  data?: unknown;
}

export interface ReviewInput {
  /** Agent system prompt (trusted). */
  systemPrompt: string;
  /** Model id understood by the injected provider (e.g. 'deepseek/deepseek-v4-flash'). */
  model: string;
  /** The PR's unified diff (already parsed; hunks carry new-side line numbers). */
  diff: UnifiedDiff;
  /** Injected LLM provider (OpenRouter in CI, OpenAI/Anthropic in the studio). */
  llm: LLMProvider;
  /** 'auto' (default) picks single-pass unless the diff is large + multi-file. */
  strategy?: ReviewStrategy;
  /** Resolved skill bodies (NOT slugs). */
  skills?: string[];
  /** Curated memory items. */
  memory?: string[];
  /** Project documents (untrusted; one delimiter-wrapped block per path). Empty/undefined → no section, no policy. */
  specs?: SpecDoc[];
  /**
   * Optional callers-of-changed-symbols digest (T1.3). Untrusted; rendered
   * before the diff section. Empty/undefined → section omitted.
   */
  callers?: string;
  /**
   * Optional repo skeleton / map (T3). Untrusted; rendered before the project
   * context section. Empty/undefined → section omitted.
   */
  repoMap?: string;
  /** PR author's description/body (untrusted; truncated + delimiter-wrapped in
      the prompt). Empty/undefined → section omitted. */
  prDescription?: string;
  /** Task framing line, e.g. "Review PR #482 …". */
  task?: string;
  /**
   * Derived PR intent (untrusted). When set: rendered as `## PR intent & scope`,
   * the trusted SCOPE POLICY is added, the model tags findings `in_scope`, and
   * the scope gate runs after grounding. Undefined → behaviour unchanged.
   */
  intent?: PromptIntent;
  /** Correlation id stamped on every structured log line (shared with the intent call). */
  correlationId?: string;
  /** Optional structured logger (see ReviewLogger). */
  logger?: ReviewLogger;
  /** Override the structured-output retry budget. */
  maxRetries?: number;
  /** Override the map-reduce line threshold. */
  mapThresholdLines?: number;
  /**
   * OpenRouter session id — forwarded on every LLM call so all chunks of this
   * review group into one session in the OpenRouter dashboard.
   */
  sessionId?: string;
  /** Progress sink. */
  onEvent?: (e: ReviewEvent) => void;
  /**
   * Cancellation checkpoint, called before each (expensive) chunk LLM call.
   * Supply a function that THROWS to abort mid-run (the caller owns the error
   * type, e.g. the server's RunCancelledError); the engine stays agnostic.
   */
  checkCancelled?: () => void;
}

export interface ReviewOutcome {
  /** The reduced, GROUNDED review (findings that survived the citation gate). */
  review: Review;
  /** Human-readable grounding summary, e.g. "3/4 passed". */
  grounding: string;
  /** Findings dropped by grounding, with reasons (for logs / "never go silent"). */
  dropped: { finding: Finding; reason: string }[];
  /** Which path ran. */
  mode: ReviewMode;
  /** Prompt assembly (for the run trace). Single-pass: the one call; map-reduce: the whole-diff assembly. */
  assembly: PromptAssembly;
  /** Per-chunk labels (for the run trace's tool_calls). */
  chunks: { label: string }[];
  /** One entry per model call (one per chunk): usage and wall-clock, for the run trace. costUsd null = unknown price. */
  calls: {
    label: string;
    tokensIn: number;
    tokensOut: number;
    costUsd: number | null;
    costSource: 'provider' | 'estimate' | null;
    ms: number;
  }[];
  /** Prompt section stats (estimated tokens per section) of the same assembly `assembly` reports. */
  sections: PromptSectionStat[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** Run-level cost source: `provider` only when every call is, null when the cost is unknown. */
  costSource: 'provider' | 'estimate' | null;
  /** Joined raw model outputs (for the run trace). */
  raw: string;
  /** Scope-gate counts — present only when the review ran with an intent. */
  scope?: { inScope: number; droppedOutOfScope: number; outOfScopeSignals: number };
}

function selectMode(strategy: ReviewStrategy, diff: UnifiedDiff, threshold: number): ReviewMode {
  if (strategy === 'single-pass') return 'single-pass';
  if (strategy === 'map-reduce') return diff.files.length > 1 ? 'map-reduce' : 'single-pass';
  // auto: map-reduce only when the diff is both large AND multi-file (else 1 call).
  const totalLines = diff.files.reduce((n, f) => n + f.additions + f.deletions, 0);
  return totalLines > threshold && diff.files.length > 1 ? 'map-reduce' : 'single-pass';
}

export async function reviewPullRequest(input: ReviewInput): Promise<ReviewOutcome> {
  const threshold = input.mapThresholdLines ?? DEFAULT_MAP_THRESHOLD_LINES;
  const maxRetries = input.maxRetries ?? DEFAULT_REVIEW_MAX_RETRIES;
  const mode = selectMode(input.strategy ?? 'auto', input.diff, threshold);
  const emit = (kind: RunEventKind, msg: string, data?: unknown) =>
    input.onEvent?.({ kind, msg, data });

  const promptParts = {
    system: input.systemPrompt,
    skills: input.skills,
    memory: input.memory,
    specs: input.specs,
    callers: input.callers,
    repoMap: input.repoMap,
    prDescription: input.prDescription,
    task: input.task,
    intent: input.intent,
  };
  const { logger, correlationId } = input;
  // With an intent the model also tags `in_scope`; the schemaName stays
  // 'Review' either way (mock providers key fixtures by it).
  const schema = input.intent ? ScopedReviewSchema : ReviewSchema;

  // Whole-diff assembly is the trace default; overwritten below for single-pass.
  const whole = assemblePrompt({ ...promptParts, diff: input.diff.raw });
  let assembly: PromptAssembly = whole.assembly;
  let sections: PromptSectionStat[] = whole.sections;

  const chunks =
    mode === 'map-reduce'
      ? input.diff.files.map((f) => ({ label: f.path, diffText: sliceDiff(input.diff, f.path) }))
      : [{ label: 'all files', diffText: input.diff.raw }];

  emit(
    'info',
    mode === 'map-reduce'
      ? `Large diff → map-reduce over ${input.diff.files.length} files`
      : `Reviewing ${input.diff.files.length} changed file(s) in one pass`,
  );

  const partials: Review[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  const raws: string[] = [];
  const calls: ReviewOutcome['calls'] = [];

  for (const chunk of chunks) {
    // Cancellation checkpoint — stop before the next (expensive) LLM call.
    input.checkCancelled?.();
    // 'map:' prefix only for the map-reduce path (one call per file). In
    // single-pass there is exactly one chunk (the whole diff) — don't mislabel it.
    emit(
      'tool',
      mode === 'map-reduce' ? `map: reviewing ${chunk.label}` : `Reviewing ${chunk.label} in one pass`,
      { file: chunk.label },
    );
    const a = assemblePrompt({ ...promptParts, diff: chunk.diffText });
    if (mode === 'single-pass') {
      assembly = a.assembly;
      sections = a.sections;
    }
    const totalChars = a.messages.reduce((n, m) => n + m.content.length, 0);
    logger?.info(
      {
        event: 'llm.prompt',
        call: 'review',
        correlationId,
        model: input.model,
        mode,
        chunk: chunk.label,
        sections: a.sections,
        totalChars,
        estTokens: a.sections.reduce((n, sec) => n + sec.estTokens, 0),
      },
      'review prompt assembled',
    );
    logger?.verbose?.(
      {
        event: 'llm.prompt.verbose',
        call: 'review',
        correlationId,
        chunk: chunk.label,
        trustedText: { system: a.messages[0]?.content ?? '' },
      },
      'review prompt (trusted parts)',
    );
    const started = Date.now();
    const res = await input.llm.completeStructured<Review>({
      model: input.model,
      schema,
      schemaName: 'Review',
      messages: a.messages,
      maxRetries,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    });
    logger?.info(
      {
        event: 'llm.call',
        call: 'review',
        correlationId,
        model: res.model || input.model,
        chunk: chunk.label,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        // null = unknown price (never coerced to 0).
        costUsd: res.costUsd,
        attempts: res.attempts,
        durationMs: Date.now() - started,
      },
      'review llm call done',
    );
    calls.push({
      label: chunk.label,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      costUsd: res.costUsd,
      costSource: res.costSource,
      ms: Date.now() - started,
    });
    tokensIn += res.tokensIn;
    tokensOut += res.tokensOut;
    raws.push(res.raw);
    partials.push(res.data);
    emit('result', `${chunk.label}: ${res.data.findings.length} candidate finding(s)`);
  }

  const run = runCost(calls);

  const merged = reduceReviews(partials);
  emit(
    'result',
    `Reduced to ${merged.findings.length} finding(s); verdict=${merged.verdict}, score=${merged.score}`,
  );

  // SHARED citation-grounding gate (the only post-step; not duplicated per strategy).
  const ground = groundFindings(merged.findings, input.diff);
  const grounding = groundingSummary(ground);
  for (const d of ground.dropped) {
    emit('info', `grounding dropped "${d.finding.title}": ${d.reason}`);
  }
  emit('result', `Citation grounding: ${grounding}`);

  // Scope gate — only with an intent, and always AFTER grounding: drops
  // out-of-scope non-critical findings, keeps each out-of-scope CRITICAL as one
  // signal, and strips the `in_scope` tag from what is returned.
  let findings: Finding[] = ground.kept;
  let scope: ReviewOutcome['scope'];
  if (input.intent) {
    const gate = applyScopeGate(ground.kept);
    findings = gate.kept;
    scope = {
      inScope: gate.inScope,
      droppedOutOfScope: gate.droppedOutOfScope,
      outOfScopeSignals: gate.outOfScopeSignals,
    };
    emit(
      'info',
      `scope gate: kept ${gate.inScope} in-scope, dropped ${gate.droppedOutOfScope} out-of-scope (non-critical or merged), ${gate.outOfScopeSignals} out-of-scope critical signal(s)`,
    );
    logger?.info({ event: 'review.scope_gate', call: 'review', correlationId, ...scope }, 'review scope gate');
  }

  // Score is derived from the findings that SURVIVED grounding (and the scope
  // gate) — not the model's self-reported number — so the score, the findings
  // list, and the deterministic event always agree.
  return {
    review: { ...merged, findings, score: scoreFromFindings(findings) },
    grounding,
    dropped: ground.dropped,
    mode,
    assembly,
    chunks: chunks.map((c) => ({ label: c.label })),
    calls,
    sections,
    tokensIn,
    tokensOut,
    costUsd: run.costUsd,
    costSource: run.costSource,
    raw: raws.join('\n---\n'),
    ...(scope ? { scope } : {}),
  };
}
