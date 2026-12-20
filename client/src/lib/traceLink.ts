/**
 * Trace link helpers for opening run traces from various screens.
 */

export const TRACE_PARAM = 'trace';

/**
 * Build a trace href by adding/replacing the ?trace param.
 */
export function traceHref(pathname: string, search: string, runId: string): string {
  const params = new URLSearchParams(search);
  params.set(TRACE_PARAM, runId);
  return `${pathname}?${params.toString()}`;
}
