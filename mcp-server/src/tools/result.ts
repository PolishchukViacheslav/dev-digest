/**
 * Tool result helpers. Every tool returns either structured data (mirrored as
 * compact JSON text for clients that ignore structuredContent) or an error that
 * names the cause and the next step.
 */
import type { CallToolResult } from '@modelcontextprotocol/server';
import { ApiError } from '../api/client.js';
import { ToolInputError } from '../core/errors.js';
import { log } from '../log.js';

export function ok<T extends Record<string, unknown>>(data: T): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function fail(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Maps any thrown error to an actionable tool error. Unknown errors are logged, not leaked. */
export function toToolError(tool: string, err: unknown): CallToolResult {
  if (err instanceof ToolInputError) return fail(err.message);
  if (err instanceof ApiError) {
    if (err.code === 'api_unreachable' || err.code === 'route_not_allowed') return fail(err.message);
    return fail(`DevDigest API error ${err.status} (${err.code}): ${err.message}`);
  }
  log.error('tool failed', { tool, err: String(err) });
  return fail(`${tool} failed unexpectedly: ${err instanceof Error ? err.message : String(err)}`);
}

/** Wraps a handler so every failure becomes a tool error instead of a protocol error. */
export function guarded<A, C>(tool: string, fn: (args: A, ctx: C) => Promise<CallToolResult>) {
  return async (args: A, ctx: C): Promise<CallToolResult> => {
    try {
      return await fn(args, ctx);
    } catch (err) {
      return toToolError(tool, err);
    }
  };
}
