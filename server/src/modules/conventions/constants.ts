/** Ranked source files sent to the model (from repoIntel.getConventionSamples). */
export const SAMPLE_FILE_COUNT = 12;

/** Per-file caps keep one extraction call around 20–30K input tokens. */
export const MAX_SAMPLE_CHARS = 6_000;
export const MAX_CONFIG_CHARS = 2_500;
export const MAX_CONFIG_FILES = 8;

/** The model may propose more; we keep the first N verified ones. */
export const MAX_CANDIDATES = 12;

/** A verified snippet longer than this is treated as a paste of the whole file, not evidence. */
export const MAX_SNIPPET_LINES = 25;
/** "}" or "});" match anywhere — a snippet needs some substance to prove a rule. */
export const MIN_SNIPPET_CHARS = 8;

export const EXTRACTION_SCHEMA_NAME = 'conventions_extraction';
export const EXTRACTION_MAX_TOKENS = 4_000;
export const EXTRACTION_TIMEOUT_MS = 120_000;

/** Default name of the skill assembled from accepted conventions. */
export const CONVENTIONS_SKILL_NAME = 'repo-conventions';

/**
 * Lint / format / compiler configs that reveal deliberate team choices. Looked
 * up at the repo root and in each top-level folder the ranked samples live in
 * (monorepos keep them per package).
 */
export const CONFIG_FILE_NAMES = [
  'tsconfig.json',
  'jsconfig.json',
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  '.eslintrc.yaml',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.yml',
  '.prettierrc.yaml',
  'prettier.config.js',
  'prettier.config.cjs',
  'prettier.config.mjs',
  'biome.json',
  'biome.jsonc',
  '.editorconfig',
] as const;
