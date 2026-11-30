import type { Severity } from "@devdigest/ui";

/** Constants for the Showcase (dev-only). */

export const SEVERITIES = [
  "CRITICAL",
  "WARNING",
  "SUGGESTION",
  "INFO",
] as const satisfies readonly Severity[];

export const CATEGORIES = ["bug", "security", "perf", "style", "test"] as const;

export const MODEL_OPTIONS = ["gpt-4.1", "gpt-4o", "claude-sonnet"] as const;
