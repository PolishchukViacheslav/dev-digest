/**
 * Builds the devdigest MCP server: identity, instructions and the tool set.
 * Transport-agnostic so tests can connect it over an in-memory pair.
 */
import { McpServer } from '@modelcontextprotocol/server';
import type { DevDigestApi } from './api/client.js';
import type { Config } from './config.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

/**
 * With Tool Search on, the model sees only tool names plus these instructions
 * at startup, so they say which tasks should make it look for DevDigest tools.
 */
export const SERVER_INSTRUCTIONS =
  'DevDigest is the local AI pull-request reviewer for the repos imported into it. ' +
  'Use its tools to list the configured reviewer agents, run a review of a PR (by repo owner/name and PR number), ' +
  "read a finished review's findings, read a repo's accepted conventions, and get a PR's blast radius.";

export interface ServerDeps {
  api: DevDigestApi;
  config: Pick<Config, 'runTimeoutMs' | 'pollIntervalMs'>;
}

export function createServer({ api, config }: ServerDeps): McpServer {
  const server = new McpServer(
    { name: 'devdigest', version: '0.1.0' },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerListAgents(server, api);
  registerRunAgentOnPr(server, api, config);
  registerGetFindings(server, api);
  registerGetConventions(server, api);
  registerGetBlastRadius(server, api);
  return server;
}
