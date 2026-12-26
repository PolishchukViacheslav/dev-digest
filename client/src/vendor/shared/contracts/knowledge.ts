import { z } from 'zod';
import { Severity } from './findings.js';

/**
 * Conformance, Onboarding, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding ----
/** The five tour sections, in display order. */
export const OnboardingSectionKind = z.enum([
  'architecture',
  'critical_paths',
  'run_locally',
  'reading_path',
  'first_tasks',
]);
export type OnboardingSectionKind = z.infer<typeof OnboardingSectionKind>;

/** The fixed English title of each section kind (the UI translates its own copy). */
export const ONBOARDING_SECTION_TITLES = {
  architecture: 'Architecture overview',
  critical_paths: 'Critical paths',
  run_locally: 'How to run locally',
  reading_path: 'Guided reading path',
  first_tasks: 'First tasks',
} as const satisfies Record<OnboardingSectionKind, string>;

/** A file the reader should open, with the "why" line. */
export const OnboardingLink = z.object({
  label: z.string(),
  /** Validated repo-relative file path. */
  path: z.string().min(1),
  /** The "why" line; null when there is none. */
  note: z.string().max(160).nullable(),
});
export type OnboardingLink = z.infer<typeof OnboardingLink>;

/** One copyable command of the run-locally section. */
export const OnboardingRunStep = z.object({
  /** One line, in an allowed form. */
  command: z.string().min(1),
  /** '.' or a repo-relative package directory. */
  cwd: z.string().min(1),
  /** Shown, never copied; null when there is none. */
  note: z.string().max(120).nullable(),
});
export type OnboardingRunStep = z.infer<typeof OnboardingRunStep>;

/** A first task for a new contributor, anchored on 1..5 repo files. */
export const OnboardingTask = z.object({
  title: z.string().min(1).max(120),
  detail: z.string().max(400),
  /** Validated repo-relative file paths. */
  files: z.array(z.string().min(1)).min(1).max(5),
});
export type OnboardingTask = z.infer<typeof OnboardingTask>;

export const OnboardingSection = z
  .object({
    kind: OnboardingSectionKind,
    /** The fixed English title of `kind` (see ONBOARDING_SECTION_TITLES). */
    title: z.string(),
    body: z.string(), // markdown; architecture only, else ""
    diagram: z.string().max(4000).nullable(), // mermaid; architecture only
    /** critical_paths and reading_path rows in display order; else []. */
    links: z.array(OnboardingLink),
    /** run_locally only, else []. */
    steps: z.array(OnboardingRunStep),
    /** first_tasks only, else []. */
    tasks: z.array(OnboardingTask),
  })
  .superRefine((section, ctx) => {
    if (section.title !== ONBOARDING_SECTION_TITLES[section.kind]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['title'],
        message: `title must be "${ONBOARDING_SECTION_TITLES[section.kind]}" for kind ${section.kind}`,
      });
    }
  });
export type OnboardingSection = z.infer<typeof OnboardingSection>;

export const Onboarding = z.object({
  sections: z.array(OnboardingSection),
});
export type Onboarding = z.infer<typeof Onboarding>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

/**
 * Where a memory entry came from. `pr` + `context` are the original fields; the
 * provenance fields are optional so entries stored before they existed keep parsing.
 */
export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
  repo_id: z.string().nullish(),
  finding_id: z.string().nullish(),
  run_id: z.string().nullish(),
  multi_run_id: z.string().nullish(),
  agent_id: z.string().nullish(),
  agent_name: z.string().nullish(),
  /** What the reviewer decided about the finding this entry was learned from. */
  decision: z.enum(['accepted', 'dismissed']).nullish(),
  file: z.string().nullish(),
  start_line: z.number().int().nullish(),
  end_line: z.number().int().nullish(),
  title: z.string().nullish(),
  category: z.string().nullish(),
  /** Severity of the finding this entry was learned from; a learned dismissal never hides a more severe finding. */
  severity: Severity.nullish(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

/** Archived entries are kept (restorable) but never reach a prompt. */
export const MemoryState = z.enum(['active', 'archived']);
export type MemoryState = z.infer<typeof MemoryState>;

/** One line of an entry's history. */
export const MemoryEvent = z.object({
  action: z.enum(['created', 'edited', 'archived', 'merged', 'restored']),
  at: z.string(),
  by: z.string(),
  reason: z.string().nullable(),
  related_ids: z.array(z.string()),
});
export type MemoryEvent = z.infer<typeof MemoryEvent>;

/** A stored memory entry as the Memory page and the API see it. */
export const MemoryEntry = MemoryItem.extend({
  id: z.string(),
  /** Null for global / team entries. */
  repo_id: z.string().nullable(),
  repo_full_name: z.string().nullable(),
  state: MemoryState,
  created_at: z.string(),
  updated_at: z.string(),
  last_used_at: z.string().nullable(),
  history: z.array(MemoryEvent),
});
export type MemoryEntry = z.infer<typeof MemoryEntry>;

/**
 * Body of the `learn` finding action. `confirm_wide_scope` must be true when the
 * scope is not `repo`: that rule is NOT a Zod refine, because it has to answer
 * 422 `wide_scope_unconfirmed` through the domain policy.
 */
export const LearnRequest = z.object({
  content: z.string().min(1).max(2000),
  kind: MemoryKind,
  scope: MemoryScope,
  confidence: z.number().min(0).max(1),
  confirm_wide_scope: z.boolean(),
});
export type LearnRequest = z.infer<typeof LearnRequest>;

/** `created` is false when the finding already had an entry. */
export const LearnResponse = z.object({
  memory_id: z.string(),
  created: z.boolean(),
});
export type LearnResponse = z.infer<typeof LearnResponse>;

/** Partial edit of an entry; same wide-scope rule as LearnRequest (checked in the domain). */
export const MemoryUpdate = LearnRequest.partial();
export type MemoryUpdate = z.infer<typeof MemoryUpdate>;

/** Query of `GET /memory` (comma-separated lists are split by the route). */
export const MemoryListQuery = z.object({
  scope: z.array(MemoryScope).default([]),
  kind: z.array(MemoryKind).default([]),
  include_stale: z.boolean().default(false),
  include_archived: z.boolean().default(false),
  q: z.string().optional(),
});
export type MemoryListQuery = z.infer<typeof MemoryListQuery>;

export const MemoryList = z.object({
  entries: z.array(MemoryEntry),
  counts: z.object({
    scope: z.record(MemoryScope, z.number().int().min(0)),
    kind: z.record(MemoryKind, z.number().int().min(0)),
  }),
  /** 'semantic' only when embeddings are enabled and the query was embedded. */
  search_mode: z.enum(['semantic', 'keyword']),
  last_curated_at: z.string().nullable(),
});
export type MemoryList = z.infer<typeof MemoryList>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

export const SkillSource = z.enum(['manual', 'imported_url', 'extracted', 'community']);
export type SkillSource = z.infer<typeof SkillSource>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
});
export type Skill = z.infer<typeof Skill>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

export const SkillVersion = z.object({
  skill_id: z.string(),
  version: z.number().int(),
  body: z.string(),
  message: z.string().nullable().optional(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

export const SkillStats = z.object({
  used_by_count: z.number().int(),
  agents: z.array(z.object({ id: z.string(), name: z.string() })),
  version_count: z.number().int(),
  findings_by_category: z.record(z.string(), z.number()),
  findings_last_30d: z.number().int(),
});
export type SkillStats = z.infer<typeof SkillStats>;

export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  ignored_files: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

/** A skill name is a slug: it names the skill file and its prompt heading. */
export const SkillSlug = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and dashes');

// ---- Conventions ----
/** Review state of an extracted convention: only `accepted` ones go into a skill. */
export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  confidence: z.number().min(0).max(1),
  /** Kept for older readers; always equals `status === 'accepted'`. */
  accepted: z.boolean(),
  status: ConventionStatus,
  /** Short area label from the model ("error handling", "api layer"…). */
  category: z.string().nullable(),
  /** 1-based line range of `evidence_snippet` in `evidence_path`, located by code (not by the model). */
  evidence_start_line: z.number().int().nullable(),
  evidence_end_line: z.number().int().nullable(),
  created_at: z.string(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

/** What one extraction run did — returned by the extract endpoint only. */
export const ConventionScanStats = z.object({
  /** Files the code picked and sent to the model (configs first, then ranked samples). */
  sample_files: z.array(z.string()),
  /** Candidates the model proposed. */
  proposed: z.number().int(),
  /** Dropped by code: file missing or snippet not found in it. */
  dropped_no_evidence: z.number().int(),
  /** Dropped by code: same rule already accepted/rejected on an earlier scan. */
  skipped_duplicates: z.number().int(),
});
export type ConventionScanStats = z.infer<typeof ConventionScanStats>;

export const ConventionList = z.object({
  candidates: z.array(ConventionCandidate),
  /** When the newest candidate was stored; null = extraction never ran for this repo. */
  last_scan_at: z.string().nullable(),
  scan: ConventionScanStats.optional(),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** Edit one candidate: decide it, reword it, or both. */
export const ConventionPatch = z
  .object({
    status: ConventionStatus.optional(),
    rule: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((p) => p.status !== undefined || p.rule !== undefined, {
    message: 'Provide status or rule',
  });
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** Pre-filled skill built from the accepted candidates; the user edits it before saving. */
export const ConventionSkillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  convention_ids: z.array(z.string()),
});
export type ConventionSkillDraft = z.infer<typeof ConventionSkillDraft>;

/** Save the (edited) draft as a skill. Type and source are fixed by the server: convention / extracted. */
export const ConventionSkillInput = z.object({
  /** Accepted candidates this skill is built from; omitted = all accepted (one skill per subset → several skills). */
  convention_ids: z.array(z.string().uuid()).min(1).optional(),
  name: SkillSlug,
  description: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(50_000),
  enabled: z.boolean().default(false),
});
export type ConventionSkillInput = z.infer<typeof ConventionSkillInput>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// ---- Onboarding tour (stored + served) ----
// Declared after `Provider` (Agents block) on purpose: it is used at module load.

/** Why a tour is a skeleton (deterministic facts only), by precedence. */
export const OnboardingSkeletonReason = z.enum([
  'clone_missing',
  'index_missing',
  'index_incomplete',
  'model_not_configured',
  'model_failed',
  'model_invalid_output',
  'input_over_budget',
]);
export type OnboardingSkeletonReason = z.infer<typeof OnboardingSkeletonReason>;

export const OnboardingTourMode = z.enum(['model', 'skeleton']);
export type OnboardingTourMode = z.infer<typeof OnboardingTourMode>;

/** The stored tour: the five sections plus the facts needed to judge it. */
export const OnboardingTour = Onboarding.extend({
  /** Index commit the tour was built from; null when there was no index. */
  indexed_sha: z.string().nullable(),
  files_indexed: z.number().int().min(0),
  /** ISO timestamp. */
  generated_at: z.string(),
  mode: OnboardingTourMode,
  /** Non-null iff mode is 'skeleton'. */
  skeleton_reason: OnboardingSkeletonReason.nullable(),
  /** Null iff mode is 'skeleton'. */
  provider: Provider.nullable(),
  /** Null iff mode is 'skeleton'. */
  model: z.string().nullable(),
}).superRefine((tour, ctx) => {
  const skeleton = tour.mode === 'skeleton';
  if (skeleton !== (tour.skeleton_reason !== null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['skeleton_reason'],
      message: 'skeleton_reason must be set iff mode is skeleton',
    });
  }
  if (skeleton !== (tour.provider === null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['provider'],
      message: 'provider must be null iff mode is skeleton',
    });
  }
  if (skeleton !== (tour.model === null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['model'],
      message: 'model must be null iff mode is skeleton',
    });
  }
});
export type OnboardingTour = z.infer<typeof OnboardingTour>;

/** GET/POST /repos/:id/onboarding body. */
export const OnboardingTourState = z.object({
  repo_id: z.string(),
  /** Latest indexed SHA of the repo; null → never indexed. */
  current_indexed_sha: z.string().nullable(),
  /** current_indexed_sha non-empty and tour.indexed_sha !== current_indexed_sha. */
  stale: z.boolean(),
  /** null → never generated (empty state). */
  tour: OnboardingTour.nullable(),
  /** POST only: this attempt fell back to a skeleton and the stored model tour was kept; else null. */
  not_replaced_reason: OnboardingSkeletonReason.nullable(),
});
export type OnboardingTourState = z.infer<typeof OnboardingTourState>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
