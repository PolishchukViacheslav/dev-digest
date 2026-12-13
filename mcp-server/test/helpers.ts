import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { DevDigestApi } from '../src/api/client.js';
import { createServer } from '../src/server.js';

/** A DevDigestApi whose methods throw unless a test overrides them. */
export function fakeApi(overrides: Partial<DevDigestApi> = {}): DevDigestApi {
  const missing = (name: string) => () => {
    throw new Error(`fakeApi.${name} not stubbed`);
  };
  return {
    listRepos: missing('listRepos'),
    listAgents: missing('listAgents'),
    getPullByNumber: missing('getPullByNumber'),
    getPull: missing('getPull'),
    listRuns: missing('listRuns'),
    listReviews: missing('listReviews'),
    getConventions: missing('getConventions'),
    startReview: missing('startReview'),
    getBlast: missing('getBlast'),
    ...overrides,
  } as DevDigestApi;
}

/** Connects a real MCP client to the server over an in-memory transport pair. */
export async function connect(api: DevDigestApi) {
  const server = createServer({ api, config: { runTimeoutMs: 1_000, pollIntervalMs: 1 } });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(clientT);
  return { client, server };
}
