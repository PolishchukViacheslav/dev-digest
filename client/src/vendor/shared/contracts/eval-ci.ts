import { z } from 'zod';
import { Verdict, Finding, Severity } from './findings.js';
import { Conformance, Provider, CiFailOn, MemoryKind, MemorySource } from './knowledge.js';

/**
 * A4 — CI / Compose / Conformance API contracts.
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `Conformance` lives in `knowledge.ts`; here we add the *API-facing*
 * request/response shapes (records persisted in `composed_reviews`,
 * `ci_installations`, `ci_runs`, `conformance_checks`). The eval shapes live in
 * `eval.ts`.
 */

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

export const CiSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export type CiSlug = z.infer<typeof CiSlug>;

export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTrigger = z.infer<typeof CiTrigger>;

export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

export const CiFileKind = z.enum(['manifest', 'skill', 'memory', 'runner', 'ci_file']);
export type CiFileKind = z.infer<typeof CiFileKind>;

export const CiVerdict = z.enum(['request_changes', 'comment', 'approve']);
export type CiVerdict = z.infer<typeof CiVerdict>;

export const CiErrorKind = z.enum([
  'missing_api_key',
  'llm_error',
  'github_error',
  'manifest_invalid',
  'diff_unavailable',
  'internal',
]);
export type CiErrorKind = z.infer<typeof CiErrorKind>;

/** One generated file in the CI bundle. */
export const CiFile = z.object({
  path: z.string(),
  kind: CiFileKind,
  editable: z.boolean(),
  size_bytes: z.number().int(),
  contents: z.string().nullable(), // null for runner files in preview
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Skills must be valid slugs; tolerate both missing/null → empty array.
  skills: z
    .array(CiSlug)
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
  // Manifest version tracks the agent config version at export.
  manifest_version: z.number().int().min(1).optional(),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/), // "owner/name"
  target: CiTarget.default('gha'),
  /** "preview" for preview; "open_pr" opens a PR; "zip" downloads a zip. */
  action: z.enum(['preview', 'open_pr', 'zip']).default('preview'),
  post_as: CiPostAs.default('github_review'),
  triggers: z.array(CiTrigger).min(1).default(['opened', 'synchronize']),
  ci_file_override: z.string().max(65536).nullable().default(null),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type CiExportInputBody = z.input<typeof CiExportInput>;

/** One entry of `.devdigest/memory.jsonl`. */
export const CiMemoryEntry = z.object({
  id: z.string(),
  scope: z.enum(['repo', 'global']),
  kind: MemoryKind,
  content: z.string().max(2000),
  confidence: z.number().min(0).max(1).nullable(),
  sources: z.array(MemorySource),
  updated_at: z.string(), // ISO-8601
});
export type CiMemoryEntry = z.infer<typeof CiMemoryEntry>;

/** A persisted CI installation (mirrors `ci_installations`). */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  status: z.enum(['pr_open', 'active', 'pr_closed', 'manual']),
  manifest_path: z.string(),
  manifest_version: z.number().int(),
  ci_file_version: z.string(), // 12-hex SHA-256 prefix
  setup_pr_url: z.string().nullable(),
  setup_pr_number: z.number().int().nullable(),
  update_available: z.boolean(),
  runs_ingested: z.boolean(),
  installed_at: z.string(),
  last_run: z
    .object({ status: z.string(), ran_at: z.string() })
    .nullable(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `POST /agents/:id/export-ci` for preview and open_pr. */
export const CiExport = z.object({
  installation: CiInstallation.nullable(),
  files: z.array(CiFile),
  pr_url: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

export const CiRunStatus = z.enum(['succeeded', 'no_findings', 'failed']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

export const CiInstallationStatus = z.enum(['pr_open', 'active', 'pr_closed', 'manual']);
export type CiInstallationStatus = z.infer<typeof CiInstallationStatus>;

/*
 * Bounds of the numbers in a result artifact. The artifact is untrusted input (anyone who can change
 * the workflow can upload one) and JSON admits values no run produces: `1e400` parses to Infinity,
 * and counts can be negative. Integer columns that store them are Postgres int4.
 */
const ARTIFACT_COUNT_MAX = 10_000;
const ARTIFACT_LINE_MAX = 10_000_000;
const ARTIFACT_TOKENS_MAX = 100_000_000;
const ARTIFACT_COST_USD_MAX = 10_000;
/** One day; the GitHub Actions job is capped at 15 minutes. */
const ARTIFACT_DURATION_MS_MAX = 86_400_000;
const ARTIFACT_RUN_ATTEMPT_MAX = 1_000;
const PG_INT_MAX = 2_147_483_647;

const artifactCount = () => z.number().int().nonnegative().max(ARTIFACT_COUNT_MAX);
const artifactLine = () => z.number().int().nonnegative().max(ARTIFACT_LINE_MAX);
const artifactTokens = () => z.number().int().nonnegative().max(ARTIFACT_TOKENS_MAX);
/** A GitHub id (repository, workflow run): a positive integer that fits a JS number exactly. */
const githubId = () => z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** Artifact finding. */
export const CiArtifactFinding = z.object({
  severity: Severity,
  category: z.string(),
  title: z.string().max(200),
  file: z.string(),
  start_line: artifactLine().nullable(),
  end_line: artifactLine().nullable(),
});
export type CiArtifactFinding = z.infer<typeof CiArtifactFinding>;

/** Memory pulled in the artifact (reuses RunTrace shape). */
export const CiArtifactMemory = z.object({
  id: z.string(),
  scope: z.enum(['repo', 'global']),
  kind: MemoryKind,
  text: z.string().max(500),
});
export type CiArtifactMemory = z.infer<typeof CiArtifactMemory>;

/** Log line in the artifact. */
export const CiArtifactLogLine = z.object({
  t: z.string(),
  kind: z.enum(['info', 'tool', 'result', 'error']),
  msg: z.string().max(500),
});
export type CiArtifactLogLine = z.infer<typeof CiArtifactLogLine>;

/**
 * The artifact shape uploaded by the CI runner (`devdigest-result.json`).
 * Version 2 — the full provenance and outcome, ≤ 256 KB.
 */
export const CiResultArtifact = z
  .object({
    schema_version: z.literal(2),
    provenance: z.object({
      ci_system: z.enum(['gha', 'circle', 'jenkins', 'cli']),
      repository_id: githubId().nullable(),
      repository: z.string(),
      pr_number: z.number().int().positive().max(PG_INT_MAX),
      head_sha: z.string().regex(/^[a-f0-9]{40}$/),
      config_sha: z.string().regex(/^[a-f0-9]{40}$/).nullable(),
      run_id: githubId().nullable(),
      run_attempt: z.number().int().positive().max(ARTIFACT_RUN_ATTEMPT_MAX).nullable(),
      agent: z.string(),
      manifest_version: z.number().int().nonnegative().max(PG_INT_MAX).nullable(),
      skills: z.array(CiSlug),
      model: z.string(),
      provider: z.string(),
      runner_version: z.string(),
      dependencies: z.object({ reviewer_core: z.string(), node: z.string() }),
    }),
    outcome: z.object({
      status: z.enum(['succeeded', 'no_findings', 'failed']),
      error_kind: CiErrorKind.nullable(),
      posted_as: CiPostAs,
      verdict: CiVerdict.nullable(),
      fail_on: CiFailOn.nullable(),
      gate_triggered: z.boolean().nullable(),
      blockers: artifactCount().nullable(),
      // The counts are informational: ingest derives them from `findings` (the runner writes them that way).
      findings_count: artifactCount(),
      critical: artifactCount(),
      warning: artifactCount(),
      suggestion: artifactCount(),
      findings: z.array(CiArtifactFinding).max(50),
      grounding: z.object({ kept: artifactCount(), dropped: artifactCount() }).nullable(),
      tokens_in: artifactTokens().nullable(),
      tokens_out: artifactTokens().nullable(),
      cost_usd: z.number().finite().nonnegative().max(ARTIFACT_COST_USD_MAX).nullable(),
      /** Where `cost_usd` came from; optional so artifacts of older runners still validate. */
      cost_source: z.enum(['provider', 'estimate']).nullable().optional(),
      duration_ms: z.number().int().nonnegative().max(ARTIFACT_DURATION_MS_MAX),
      memory_pulled: z.array(CiArtifactMemory).max(10),
      log: z.array(CiArtifactLogLine).max(200),
    }),
  })
  .superRefine((artifact, ctx) => {
    // For gha, repository_id, run_id and run_attempt are required.
    if (artifact.provenance.ci_system === 'gha') {
      if (artifact.provenance.repository_id === null || artifact.provenance.repository_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['provenance', 'repository_id'],
          message: 'required for gha',
        });
      }
      if (artifact.provenance.run_id === null || artifact.provenance.run_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['provenance', 'run_id'],
          message: 'required for gha',
        });
      }
      if (artifact.provenance.run_attempt === null || artifact.provenance.run_attempt === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['provenance', 'run_attempt'],
          message: 'required for gha',
        });
      }
    }
  });
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

/** Response of `POST /ci/refresh`. */
export const CiRefreshResult = z.object({
  accepted: z.number().int(),
  skipped: z.object({
    rejected: z.number().int(),
    artifact_missing: z.number().int(),
    artifact_expired: z.number().int(),
    github_error: z.number().int(),
  }),
  degraded: z.boolean(),
  message: z.string().nullable(),
});
export type CiRefreshResult = z.infer<typeof CiRefreshResult>;

/** A CI run row (mirrors `ci_runs`) — ingested from GitHub Actions artifacts. */
export const CiRun = z.object({
  id: z.string(),
  run_id: z.string(), // agent_run_id
  agent_id: z.string().nullable(),
  agent_name: z.string(),
  repo: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string().max(256),
  head_sha: z.string(),
  ran_at: z.string(),
  duration_s: z.number().int().nullable(),
  status: CiRunStatus,
  error_kind: CiErrorKind.nullable(),
  verdict: CiVerdict.nullable(),
  gate_triggered: z.boolean().nullable(),
  findings: z.object({
    critical: z.number().int(),
    warning: z.number().int(),
    suggestion: z.number().int(),
  }),
  findings_count: z.number().int(),
  cost_usd: z.number().nullable(),
  source: z.literal('gha'),
  actions_run_url: z.string(),
});
export type CiRun = z.infer<typeof CiRun>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
