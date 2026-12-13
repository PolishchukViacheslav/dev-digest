import { describe, expect, it } from 'vitest';
import type { ApiConventions } from '../src/api/types.js';
import { AGENTS, REPOS } from './fixtures.js';
import { connect, fakeApi } from './helpers.js';

const CONVENTIONS: ApiConventions = {
  last_scan_at: '2026-11-29T21:39:01.875Z',
  candidates: [
    { id: 'c1', rule: 'Use queryOptions factories', category: 'state', status: 'accepted', accepted: true, confidence: 1, evidence_path: 'client/src/lib/queries/a.ts', evidence_start_line: 3, evidence_end_line: 9 },
    { id: 'c2', rule: 'Pending rule', category: 'naming', status: 'pending', accepted: false, confidence: 0.8, evidence_path: 'x.ts', evidence_start_line: 1, evidence_end_line: 2 },
    { id: 'c3', rule: 'Rejected rule', category: 'naming', status: 'rejected', accepted: false, confidence: 0.5, evidence_path: 'y.ts', evidence_start_line: 1, evidence_end_line: 1 },
  ],
};

describe('read tools', () => {
  it('list_agents is read-only and returns compact agents', async () => {
    const { client } = await connect(fakeApi({ listAgents: async () => AGENTS }));
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'list_agents');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tool?.outputSchema).toBeDefined();

    const res = await client.callTool({ name: 'list_agents', arguments: {} });
    const agents = (res.structuredContent as { agents: { name: string; description: string }[] }).agents;
    expect(agents.map((a) => a.name)).toEqual(['General Reviewer', 'Security Reviewer', 'Performance Reviewer']);
    expect(agents[1]?.description.length).toBeLessThanOrEqual(160);
  });

  it('get_conventions returns accepted rules with evidence by default', async () => {
    const { client } = await connect(fakeApi({ listRepos: async () => REPOS, getConventions: async () => CONVENTIONS }));
    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'PolishchukViacheslav/dev-digest' } });
    expect(res.structuredContent).toMatchObject({
      repo: 'PolishchukViacheslav/dev-digest',
      conventions: [{ rule: 'Use queryOptions factories', status: 'accepted', evidence: 'client/src/lib/queries/a.ts:3-9' }],
    });
  });

  it('get_conventions can include pending candidates but never rejected ones', async () => {
    const { client } = await connect(fakeApi({ listRepos: async () => REPOS, getConventions: async () => CONVENTIONS }));
    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'acme/payments-api', include_pending: true } });
    const rules = (res.structuredContent as { conventions: { rule: string }[] }).conventions.map((c) => c.rule);
    expect(rules).toEqual(['Use queryOptions factories', 'Pending rule']);
  });

  it('get_conventions explains how to recover from an unknown repo', async () => {
    const { client } = await connect(fakeApi({ listRepos: async () => REPOS }));
    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'nope/nope' } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/Imported repos: ai-agentic-engineering-neo\/dev-digest/);
  });
});
