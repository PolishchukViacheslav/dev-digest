/**
 * Trace link helpers. A page that lists runs opens the shared run-trace drawer in place for the run
 * named in `?trace=<runId>`, so the link is shareable and survives a reload.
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

/** The same page without `?trace=` (closing the drawer keeps every other param). */
export function withoutTraceHref(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(TRACE_PARAM);
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}
