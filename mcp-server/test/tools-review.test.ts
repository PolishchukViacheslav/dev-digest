import { describe, expect, it } from 'vitest';
import type { DevDigestApi } from '../src/api/client.js';
import { AGENTS, REPOS, finding, review, run } from './fixtures.js';
import { connect, fakeApi } from './helpers.js';

const PULL = { id: 'pr-3', number: 3, title: 'test: Add vulnerable security-demo fixture', status: 'closed', head_sha: 's' };

function reviewApi(over: Partial<DevDigestApi> = {}): DevDigestApi {
  return fakeApi({
    listAgents: async () => AGENTS,
    listRepos: async () => REPOS,
    getPullByNumber: async () => PULL,
    getPull: async () => ({ ...PULL, files: [{ path: 'demo/vuln.ts' }] }),
    startReview: async () => ({ runs: [{ run_id: 'run-9', agent_id: 'a-sec', agent_name: 'Security Reviewer' }] }),
    listRuns: async () => [run({ run_id: 'run-9', status: 'done' })],
    listReviews: async () => [
      review({ run_id: 'run-9', findings: [finding({ severity: 'CRITICAL', title: 'SQL injection', file: 'demo/vuln.ts', start_line: 12, end_line: 14 })] }),
    ],
    ...over,
  });
}

describe('review tools', () => {
  it('exposes the five lab tools with the expected annotations', async () => {
    const { client } = await connect(reviewApi());
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr']);
    expect(byName.get_blast_radius?.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.run_agent_on_pr?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(byName.get_findings?.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.get_findings?.inputSchema.required).toEqual(['repo', 'pr']);
  });

  it('run_agent_on_pr waits for the run and returns verdict + counts', async () => {
    const { client } = await connect(reviewApi());
    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'ai-agentic-engineering-neo/dev-digest', pr: 3, agent: 'Security Reviewer' },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      run_id: 'run-9',
      status: 'done',
      agent: 'Security Reviewer',
      counts: { critical: 1, warning: 0, suggestion: 0 },
    });
  });

  it('run_agent_on_pr reports a failed run as a tool error with the cause', async () => {
    const { client } = await connect(reviewApi({ listRuns: async () => [run({ run_id: 'run-9', status: 'failed', error: 'OPENROUTER_API_KEY is not configured' })] }));
    const res = await client.callTool({ name: 'run_agent_on_pr', arguments: { repo: 'acme/payments-api', pr: 3, agent: 'Security' } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/OPENROUTER_API_KEY/);
  });

  it('get_findings returns the findings of a run', async () => {
    const { client } = await connect(reviewApi());
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 3, run_id: 'run-9' } });
    expect(res.structuredContent).toMatchObject({
      run_id: 'run-9',
      verdict: 'request_changes',
      findings: [{ severity: 'CRITICAL', title: 'SQL injection', file: 'demo/vuln.ts', lines: '12-14' }],
      omitted: 0,
    });
  });

  it('get_findings tells the agent to start a review when there is none', async () => {
    const { client } = await connect(reviewApi({ listReviews: async () => [], listRuns: async () => [] }));
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 3, agent: 'Security Reviewer' } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/No finished review by Security Reviewer.*run_agent_on_pr/);
  });

  it('get_findings rejects an invalid severity at the schema edge', async () => {
    const { client } = await connect(reviewApi());
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 3, min_severity: 'BLOCKER' } });
    expect(res.isError).toBe(true);
  });
});

describe('get_blast_radius (lab stub)', () => {
  it('says honestly that the map is not available yet', async () => {
    const { client } = await connect(fakeApi());
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 3 } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/not available yet/);
  });
});
