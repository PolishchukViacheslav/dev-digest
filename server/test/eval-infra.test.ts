/** Eval infrastructure without a database: diff source, agent source, mapper. */
import { describe, it, expect, vi } from 'vitest';
import { GitOrPatchDiffSource } from '../src/modules/eval/infrastructure/diff-source.js';
import { AgentsEvalSource, type AgentRowLike } from '../src/modules/eval/infrastructure/agent-source.js';
import { toEvalRunSummary, type EvalRunRow } from '../src/modules/eval/mapper.js';
import type { EvalFinding } from '../src/modules/eval/ports.js';

const finding: EvalFinding = {
  id: 'f1', file: 'src/a.ts', startLine: 2, endLine: 3, severity: 'warning', category: 'bug', title: 't',
  decision: 'accepted', reviewId: 'r1', agentId: 'a1',
  pr: { id: 'pr1', number: 7, title: 'T', body: null, base: 'main', headSha: 'abc' },
  repo: { id: 'repo1', owner: 'o', name: 'n' },
};

const section = (p: string) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1,1 +1,2 @@\n x\n+y\n`;

describe('GitOrPatchDiffSource', () => {
  it("diff source returns the finding's file section of git diff base...head", async () => {
    const gitDiff = vi.fn(async () => ({ raw: section('src/b.ts') + section('src/a.ts') }));
    const prFilePatch = vi.fn(async () => null);
    const out = await new GitOrPatchDiffSource({ gitDiff, prFilePatch }).fileDiff(finding);
    expect(out).toBe(section('src/a.ts'));
    expect(gitDiff).toHaveBeenCalledWith({ owner: 'o', name: 'n' }, 'main', 'abc');
    expect(prFilePatch).not.toHaveBeenCalled();
  });

  it('diff source falls back to the pr_files patch with headers when git fails or lacks the file', async () => {
    const patch = '@@ -1,1 +1,2 @@\n x\n+y\n';
    const prFilePatch = vi.fn(async () => patch);
    const failing = new GitOrPatchDiffSource({
      gitDiff: async () => {
        throw new Error('no clone');
      },
      prFilePatch,
    });
    expect(await failing.fileDiff(finding)).toBe(section('src/a.ts'));
    const lacking = new GitOrPatchDiffSource({ gitDiff: async () => ({ raw: section('src/other.ts') }), prFilePatch });
    expect(await lacking.fileDiff(finding)).toBe(section('src/a.ts'));
    expect(prFilePatch).toHaveBeenCalledWith('pr1', 'src/a.ts');
  });

  it('diff source returns null when neither has the file (EP-AC22)', async () => {
    const src = new GitOrPatchDiffSource({
      gitDiff: async () => ({ raw: '' }),
      prFilePatch: async () => null,
    });
    expect(await src.fileDiff(finding)).toBeNull();
  });
});

describe('AgentsEvalSource', () => {
  it('agent source keeps only enabled skills, in agent order, with version, type and body', async () => {
    const agent: AgentRowLike = {
      id: 'a1', name: 'Sec', model: 'm', enabled: true, version: 4, provider: 'openrouter',
      systemPrompt: 'sp', strategy: 'single-pass',
    };
    const sk = (id: string, enabled: boolean, version: number) => ({
      id, name: `n-${id}`, version, type: 'rubric', body: `body-${id}`, enabled,
    });
    const src = new AgentsEvalSource({
      getById: async (_w, id) => (id === 'a1' ? agent : undefined),
      list: async () => [agent],
      linkedSkills: async () => [
        { skill: sk('s3', true, 3), order: 2 },
        { skill: sk('s1', true, 1), order: 0 },
        { skill: sk('s2', false, 2), order: 1 },
      ],
    });
    const cfg = await src.getConfig('w', 'a1');
    expect(cfg?.version).toBe(4);
    expect(cfg?.skills).toEqual([
      { id: 's1', name: 'n-s1', version: 1, type: 'rubric', body: 'body-s1' },
      { id: 's3', name: 'n-s3', version: 3, type: 'rubric', body: 'body-s3' },
    ]);
    expect(await src.get('w', 'missing')).toBeNull();
    expect(await src.getConfig('w', 'missing')).toBeNull();
    expect(await src.list('w')).toEqual([{ id: 'a1', name: 'Sec', model: 'm', enabled: true }]);
  });
});

describe('mapper', () => {
  it('mapper builds EvalRunSummary with dataset.short = first 8 hex and progress from the row', () => {
    const version = 'deadbeef' + '0'.repeat(56);
    const row = {
      id: 'r1', workspaceId: 'w', agentId: 'a1', agentName: 'Sec', status: 'running', error: null,
      startedAt: new Date('2026-12-01T10:00:00.000Z'), finishedAt: null, progressDone: 2, progressTotal: 5,
      agentVersion: 3, provider: 'openrouter', model: 'm', datasetVersion: version, config: {}, cases: [],
      results: [], metrics: null, costUsd: null, tokensIn: 0, tokensOut: 0, durationMs: null,
    } as unknown as EvalRunRow;
    const s = toEvalRunSummary(row);
    expect(s.dataset).toEqual({ version, short: 'deadbeef', cases: 5 });
    expect(s.progress).toEqual({ done: 2, total: 5 });
    expect(s.started_at).toBe('2026-12-01T10:00:00.000Z');
    expect(s.finished_at).toBeNull();
  });
});
