/**
 * stderr logger. stdout is the JSON-RPC channel of the stdio transport, so
 * nothing under src/ may write to it (no console.log).
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, msg: string, data?: Record<string, unknown>): void {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...data });
  process.stderr.write(line + '\n');
}

export const log = {
  debug: (msg: string, data?: Record<string, unknown>) => {
    if (process.env.DEVDIGEST_MCP_DEBUG) write('debug', msg, data);
  },
  info: (msg: string, data?: Record<string, unknown>) => write('info', msg, data),
  warn: (msg: string, data?: Record<string, unknown>) => write('warn', msg, data),
  error: (msg: string, data?: Record<string, unknown>) => write('error', msg, data),
};
