#!/usr/bin/env -S npx tsx
/**
 * devdigest-mcp entry point: a local MCP server over stdio.
 *
 * Started only on demand by an MCP client (Claude Code via .mcp.json, MCP
 * Inspector) — never by scripts/dev.sh. It is a thin adapter over the DevDigest
 * API, which must already be running.
 */
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createApiClient } from './api/client.js';
import { loadConfig } from './config.js';
import { log } from './log.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const api = createApiClient(config);
  const server = createServer({ api, config });
  await server.connect(new StdioServerTransport());
  log.info('devdigest-mcp ready on stdio', { apiUrl: config.apiUrl });
}

main().catch((err: unknown) => {
  log.error('devdigest-mcp failed to start', { err: String(err) });
  process.exit(1);
});
