/**
 * Onboarding tour — always-on fact caps (spec "Contracts" table S3–S9) and clone-read limits.
 * Pure constants (R1): no imports.
 */

// --- S3 stack -------------------------------------------------------------
export const MAX_MANIFESTS = 10;
export const MAX_DEPENDENCY_NAMES = 25;

// --- S4 structure ---------------------------------------------------------
export const MAX_DIRS = 20;
export const MAX_PACKAGES = 10;

// --- S5 ranked files ------------------------------------------------------
export const MAX_RANKED_FILES = 15;
export const MAX_SIGNATURES = 5;
export const MAX_SIGNATURE_CHARS = 120;

// --- S6 / S7 --------------------------------------------------------------
export const MAX_CHAINS = 3;
export const MAX_ENDPOINTS = 30;
export const MAX_CRONS = 10;

// --- S8 run facts ---------------------------------------------------------
export const MAX_SCRIPT_ENTRIES = 20;
export const MAX_COMMAND_CHARS = 200;
export const MAX_COMPOSE_SERVICES = 20;
export const MAX_MAKEFILE_TARGETS = 20;
/** Script names taken first, per package directory, before the remaining slots are filled. */
export const PRIORITY_SCRIPT_NAMES = ['dev', 'start', 'build', 'test', 'lint', 'typecheck'] as const;

// --- S9 README ------------------------------------------------------------
export const MAX_README_CHARS = 2_000;

// --- Clone reads ----------------------------------------------------------
export const MAX_CLONE_READ_BYTES = 256 * 1024;
/** Package directories scanned (the root always counts, and comes first). */
export const MAX_PACKAGE_DIRS = 10;
/** Candidate directories probed for a manifest (any depth), most indexed files first. */
export const MAX_PROBED_DIRS = 200;

/** Manifest file names probed in the root and in candidate directories. */
export const MANIFEST_NAMES = [
  'package.json',
  'pyproject.toml',
  'go.mod',
  'requirements.txt',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'Gemfile',
  'composer.json',
] as const;

export const COMPOSE_NAMES = [
  'docker-compose.yml',
  'docker-compose.yaml',
  'compose.yml',
  'compose.yaml',
] as const;

export const MAKEFILE_NAME = 'Makefile';
export const README_NAME = 'README.md';

/** Lockfiles are checked by presence only, in this precedence order. */
export const LOCKFILES = [
  { name: 'pnpm-lock.yaml', manager: 'pnpm' },
  { name: 'yarn.lock', manager: 'yarn' },
  { name: 'package-lock.json', manager: 'npm' },
  { name: 'bun.lock', manager: 'bun' },
  { name: 'bun.lockb', manager: 'bun' },
] as const;

/** Env example files are checked by presence only (never read). */
export const ENV_EXAMPLE_NAMES = ['.env.example', '.env.sample', '.env.template'] as const;

// --- Model input budget and call (T4) ---------------------------------------
/** First-attempt input budget in estimated tokens (⌈chars / 4⌉ over every request message). */
export const ONBOARDING_BUDGET_TOKENS = 6_000;
export const ONBOARDING_SCHEMA_NAME = 'OnboardingAnswer';

// --- Payload caps applied after the model answered ------------------------------
export const MAX_BODY_CHARS = 3_000;
export const MAX_DIAGRAM_CHARS = 4_000;
export const MAX_WHY_CHARS = 160;
export const MAX_NOTE_CHARS = 120;
export const MAX_TASK_TITLE_CHARS = 120;
export const MAX_TASK_DETAIL_CHARS = 400;
export const MAX_TASKS = 5;
export const MAX_TASK_FILES = 5;
export const MAX_RUN_STEPS = 10;
export const MAX_CRITICAL_ROWS = 9;

/**
 * The one structured call of a generation. 8 000 output tokens: reasoning flash models spend
 * output before the JSON (server INSIGHTS 2026-11-30). One re-ask at most; provider-side transport
 * retries are not counted.
 */
export const ONBOARDING_CALL = {
  temperature: 0,
  maxTokens: 8_000,
  timeoutMs: 90_000,
  maxRetries: 1,
  schemaName: ONBOARDING_SCHEMA_NAME,
} as const;
