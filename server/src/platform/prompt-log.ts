/**
 * Structured prompt/LLM-call logging (pure — no I/O, no config import, so
 * domain and application code may use it). Wraps a pino-like base logger and
 * merges fixed bindings (correlationId, prId, runId, agent, call…) into every
 * line.
 *
 * Callers log prompt STRUCTURE only: section names, sources, lengths, token
 * estimates, model, refs. Never secrets, diff bodies or PR/issue/spec contents.
 * `verbose` exists only when verbose logging is effective (AppConfig
 * `promptLogVerbose`) and may carry trusted text / hunk-header outlines.
 */
export interface PromptLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  /** present only when verbose is effective; trusted text / outlines only */
  verbose?(obj: Record<string, unknown>, msg: string): void;
}

export function createPromptLogger(
  base: { info: (obj: unknown, msg?: string) => void } | undefined,
  bindings: Record<string, unknown>,
  verbose: boolean,
): PromptLogger {
  const logger: PromptLogger = {
    info: (obj, msg) => base?.info({ ...bindings, ...obj }, msg),
  };
  if (verbose) {
    logger.verbose = (obj, msg) => base?.info({ ...bindings, ...obj, verbose: true }, msg);
  }
  return logger;
}
