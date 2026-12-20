import { z } from 'zod';
import { Severity, FindingCategory } from './findings.js';
import { Provider, ReviewStrategy } from './knowledge.js';

/**
 * Eval pipeline contracts (specs/eval-pipeline.md). Every shape is prefixed
 * `Eval` because they share one barrel. Money and ratios: `null` means unknown,
 * never 0.
 */

const ratio = z.number().min(0).max(1);

// ---- Expectation ----

export const EvalExpectationType = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationType = z.infer<typeof EvalExpectationType>;

/** Preview only (POST /agents/:id/eval-cases/preview): same fields, no bounds, so an unusable range can be shown. */
export const EvalExpectationDraft = z.object({
  type: EvalExpectationType,
  file: z.string().max(500),
  start_line: z.number().int(),
  end_line: z.number().int(),
  severity: Severity.nullable(),
  category: FindingCategory.nullable(),
  title: z.string().max(200).nullable(),
});
export type EvalExpectationDraft = z.infer<typeof EvalExpectationDraft>;

/** Save / edit shape (POST/PATCH /agents/:id/eval-cases). */
export const EvalExpectation = z
  .object({
    type: EvalExpectationType,
    file: z.string().min(1).max(500),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    severity: Severity.nullable(),
    category: FindingCategory.nullable(),
    title: z.string().max(200).nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.end_line < v.start_line) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_line'],
        message: 'end_line must be greater than or equal to start_line',
      });
    }
  });
export type EvalExpectation = z.infer<typeof EvalExpectation>;

// ---- Frozen input + source ----

const EvalPrText = z.object({
  title: z.string().max(300),
  description: z.string().max(4_000),
});

/**
 * Frozen diff and PR text stored on a case. A case built from a finding holds ONE file; a manual or
 * curated case may hold up to 20 (the files of its diff).
 */
export const EvalFrozenInput = z.object({
  diff: z.string().min(1).max(65_536),
  files: z.array(z.string().min(1).max(500)).min(1).max(20),
  pr: EvalPrText,
});
export type EvalFrozenInput = z.infer<typeof EvalFrozenInput>;

/** Input typed in the case editor: a unified diff and PR text. The server derives `files` from the diff headers. */
export const EvalCaseInputDraft = z.object({
  diff: z.string().min(1).max(65_536),
  pr: EvalPrText,
});
export type EvalCaseInputDraft = z.infer<typeof EvalCaseInputDraft>;

/** Where a case came from (the triaged finding). */
export const EvalCaseSource = z.object({
  finding_id: z.string(),
  review_id: z.string(),
  pr_id: z.string(),
  repo: z.string(),
  pr_number: z.number().int().min(1),
  decision: z.enum(['accepted', 'dismissed']),
});
export type EvalCaseSource = z.infer<typeof EvalCaseSource>;

export const EvalCaseStatus = z.enum(['passed', 'failed', 'errored']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

export const EvalErrorReason = z.enum([
  'provider_error',
  'timeout',
  'invalid_output',
  'budget_exceeded',
  'run_timeout',
]);
export type EvalErrorReason = z.infer<typeof EvalErrorReason>;

// ---- Cases ----

/**
 * Latest outcome of a case: the newer of its result in the owner's latest finished suite run and its
 * latest single-case run. `matches` = kept findings at the expected location.
 */
export const EvalCaseLastResult = z.object({
  run_id: z.string(),
  status: EvalCaseStatus,
  error: EvalErrorReason.nullable(),
  matches: z.number().int().min(0),
  findings: z.number().int().min(0),
  duration_ms: z.number().int().min(0),
  cost_usd: z.number().nullable(),
  finished_at: z.string(),
});
export type EvalCaseLastResult = z.infer<typeof EvalCaseLastResult>;

/** Item of GET /agents/:id/eval-cases and GET /skills/:id/eval-cases. Exactly one of agent_id / skill_id is set. */
export const EvalCaseSummary = z.object({
  id: z.string(),
  agent_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  name: z.string().min(1).max(80),
  expectation: EvalExpectation,
  source: EvalCaseSource.nullable(),
  notes: z.string().max(2_000).nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  last_result: EvalCaseLastResult.nullable(),
});
export type EvalCaseSummary = z.infer<typeof EvalCaseSummary>;

/** Response of GET/POST/PATCH /agents/:id/eval-cases/:caseId. */
export const EvalCase = EvalCaseSummary.extend({ input: EvalFrozenInput });
export type EvalCase = z.infer<typeof EvalCase>;

/** Response of POST /agents/:id/eval-cases/preview (nothing is stored). */
export const EvalCasePreview = z.object({
  agent: z.object({ id: z.string(), name: z.string() }),
  draft: z.object({
    name: z.string(),
    expectation: EvalExpectationDraft,
    input: EvalFrozenInput,
    source: EvalCaseSource,
  }),
  needs_confirmation: z.boolean(),
  existing_case_id: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type EvalCasePreview = z.infer<typeof EvalCasePreview>;

/** Body of POST /agents/:id/eval-cases. */
export const EvalCaseCreate = z.object({
  name: z.string().min(1).max(80),
  expectation: EvalExpectation,
  notes: z.string().max(2_000).nullable().optional(),
  confirm_must_not_flag: z.boolean().optional(),
});
export type EvalCaseCreate = z.infer<typeof EvalCaseCreate>;

/** Body of POST /agents/:id/eval-cases and POST /skills/:id/eval-cases (New eval case). */
export const EvalManualCaseCreate = z.object({
  name: z.string().min(1).max(80),
  expectation: EvalExpectation,
  input: EvalCaseInputDraft,
  notes: z.string().max(2_000).nullable().optional(),
});
export type EvalManualCaseCreate = z.infer<typeof EvalManualCaseCreate>;

/**
 * Body of PATCH /agents/:id/eval-cases/:caseId and PATCH /skills/:id/eval-cases/:caseId (at least one key).
 * `input` is accepted only for manual and curated cases; the input of a case built from a finding stays frozen.
 */
export const EvalCasePatch = z
  .object({
    name: z.string().min(1).max(80).optional(),
    expectation: EvalExpectation.optional(),
    notes: z.string().max(2_000).nullable().optional(),
    input: EvalCaseInputDraft.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'at least one field is required' });
export type EvalCasePatch = z.infer<typeof EvalCasePatch>;

/** Optional executing agent of a skill run (default: the agent of the skill's latest run, else the first enabled agent). */
export const EvalRunAgentChoice = z.object({
  agent_id: z.string().uuid().optional(),
});
export type EvalRunAgentChoice = z.infer<typeof EvalRunAgentChoice>;

/** Body of POST /agents/:id/eval-case-runs and POST /skills/:id/eval-case-runs: run a case that is not stored. */
export const EvalCaseDraft = EvalRunAgentChoice.extend({
  name: z.string().min(1).max(80),
  expectation: EvalExpectation,
  input: EvalCaseInputDraft,
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

/** Body of POST /findings/:id/eval-case-run: the preview's draft; the input is rebuilt from the finding. */
export const EvalFindingCaseDraft = z.object({
  name: z.string().min(1).max(80),
  expectation: EvalExpectation,
});
export type EvalFindingCaseDraft = z.infer<typeof EvalFindingCaseDraft>;

// ---- Runs ----

/** Config frozen at run start (skills without bodies). */
export const EvalConfigSnapshot = z.object({
  agent_version: z.number().int().min(1),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  strategy: ReviewStrategy,
  skills: z.array(z.object({ id: z.string(), name: z.string(), version: z.number().int() })),
});
export type EvalConfigSnapshot = z.infer<typeof EvalConfigSnapshot>;

/** Run metrics; a ratio is null when its denominator is 0. */
export const EvalMetrics = z.object({
  recall: ratio.nullable(),
  precision: ratio.nullable(),
  citation_pass_rate: ratio.nullable(),
  passed: z.number().int().min(0),
  scored: z.number().int().min(0),
  errored: z.number().int().min(0),
  must_find_total: z.number().int().min(0),
  must_not_flag_total: z.number().int().min(0),
  findings_kept: z.number().int().min(0),
  invalid_citations: z.number().int().min(0),
});
export type EvalMetrics = z.infer<typeof EvalMetrics>;

/** One case outcome inside GET /agents/:id/eval-runs/:runId. */
export const EvalCaseResult = z.object({
  case_id: z.string(),
  case_name: z.string(),
  expectation: EvalExpectation,
  status: EvalCaseStatus,
  error: EvalErrorReason.nullable(),
  findings: z
    .array(
      z.object({
        file: z.string(),
        start_line: z.number().int(),
        end_line: z.number().int(),
        severity: Severity,
        category: FindingCategory,
        title: z.string(),
        matches: z.boolean(),
      }),
    )
    .max(50),
  dropped: z
    .array(
      z.object({
        file: z.string(),
        start_line: z.number().int(),
        end_line: z.number().int(),
        reason: z.string(),
      }),
    )
    .max(50),
  tokens_in: z.number().int().min(0),
  tokens_out: z.number().int().min(0),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().min(0),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

/**
 * Response of every single-case run (Run case). `run_id` is null for a draft: nothing is stored. A saved case's
 * run is stored as a `case` run, which never appears in a run history, trend, callout, compare or dashboard.
 */
export const EvalCaseRun = z.object({
  run_id: z.string().nullable(),
  case_id: z.string().nullable(),
  agent_id: z.string(),
  agent_name: z.string(),
  agent_version: z.number().int(),
  provider: Provider,
  model: z.string(),
  started_at: z.string(),
  finished_at: z.string(),
  result: EvalCaseResult,
});
export type EvalCaseRun = z.infer<typeof EvalCaseRun>;

export const EvalRunStatus = z.enum(['running', 'completed', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

/** Item of GET /agents/:id/eval-runs; response of POST /agents/:id/eval-runs. */
export const EvalRunSummary = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: EvalRunStatus,
  error: z.string().nullable(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  progress: z.object({ done: z.number().int().min(0), total: z.number().int().min(0) }),
  agent_version: z.number().int(),
  provider: Provider,
  model: z.string(),
  dataset: z.object({
    version: z.string().regex(/^[0-9a-f]{64}$/),
    short: z.string().regex(/^[0-9a-f]{8}$/),
    cases: z.number().int().min(0),
  }),
  metrics: EvalMetrics.nullable(),
  cost_usd: z.number().nullable(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  duration_ms: z.number().int().nullable(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

/** Response of GET /agents/:id/eval-runs/:runId (never includes diffs). */
export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalConfigSnapshot,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

/** Regression callout inside EvalRunList (always null in phase 1). */
export const EvalCallout = z.object({
  metric: z.enum(['recall', 'precision', 'citation_pass_rate']),
  delta_pts: z.number(),
  base_version: z.number().int(),
  head_version: z.number().int(),
  transitions: z
    .array(z.object({ case_name: z.string(), from: EvalCaseStatus, to: EvalCaseStatus }))
    .max(5),
});
export type EvalCallout = z.infer<typeof EvalCallout>;

/** Response of GET /agents/:id/eval-runs. */
export const EvalRunList = z.object({
  runs: z.array(EvalRunSummary).max(50),
  callout: EvalCallout.nullable(),
});
export type EvalRunList = z.infer<typeof EvalRunList>;

/** Response of GET /agents/:id/eval-runs/compare?base=&head=. */
export const EvalRunComparison = z.object({
  base: EvalRunSummary,
  head: EvalRunSummary,
  delta: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    citation_pass_rate: z.number().nullable(),
    cost_usd: z.number().nullable(),
    duration_ms: z.number().int().nullable(),
  }),
  same_dataset: z.boolean(),
  dataset_diff: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    changed: z.array(z.string()),
  }),
  transitions: z.array(
    z.object({
      case_id: z.string(),
      case_name: z.string(),
      base: EvalCaseStatus,
      head: EvalCaseStatus,
    }),
  ),
  config_diff: z.object({
    provider: z.tuple([z.string(), z.string()]).nullable(),
    model: z.tuple([z.string(), z.string()]).nullable(),
    strategy: z.tuple([z.string(), z.string()]).nullable(),
    skills: z.object({
      added: z.array(z.string()),
      removed: z.array(z.string()),
      version_changed: z.array(
        z.object({ name: z.string(), base: z.number().int(), head: z.number().int() }),
      ),
    }),
    system_prompt: z.array(
      z.object({ op: z.enum(['equal', 'add', 'remove']), text: z.string() }),
    ),
  }),
});
export type EvalRunComparison = z.infer<typeof EvalRunComparison>;

/** One point of the dashboard trend (GET /eval/dashboard). */
export const EvalTrendPoint = z.object({
  run_id: z.string(),
  started_at: z.string(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_pass_rate: z.number().nullable(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

/** Response of GET /eval/dashboard. */
export const EvalDashboard = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      model: z.string(),
      enabled: z.boolean(),
      cases: z.number().int().min(0),
      latest: EvalRunSummary.nullable(),
      trend: z.array(EvalTrendPoint).max(10),
    }),
  ),
  recent_runs: z.array(EvalRunSummary).max(20),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;
