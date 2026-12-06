import { describe, expect, it } from 'vitest';
import { ProjectContextDocsSource, type ProjectDocsDeps } from '../src/modules/brief/infrastructure/project-docs.js';
import { selectDocuments } from '../src/modules/brief/domain/documents.js';

const WS = 'ws1';
const REPO = 'repo1';

function deps(over: Partial<ProjectDocsDeps> = {}): ProjectDocsDeps & { resolveCalls: string[][] } {
  const resolveCalls: string[][] = [];
  return {
    resolveCalls,
    listEnabled: async () => [
      { id: 'a2', name: 'Security' },
      { id: 'a1', name: 'Architecture' },
    ],
    resolveDocsForAgents: async (_ws, agentIds) => {
      resolveCalls.push(agentIds);
      return agentIds[0] === 'a1' ? ['docs/arch.md', 'docs/shared.md'] : ['docs/shared.md', 'docs/sec.md'];
    },
    readDocs: async (_ws, _repo, paths) => paths.map((path) => ({ path, content: null, status: 'unreadable', tokens: 0 })),
    ...over,
  };
}

describe('ProjectContextDocsSource', () => {
  it('enabled agents with their PC-resolved paths, mapped for selectDocuments', async () => {
    const d = deps();
    const src = new ProjectContextDocsSource(d);
    const agents = await src.attachedPathsByAgent(WS, REPO);

    expect(d.resolveCalls).toEqual([['a2'], ['a1']]); // one resolve per enabled agent
    expect(agents).toEqual([
      { agentId: 'a2', agentName: 'Security', paths: ['docs/shared.md', 'docs/sec.md'] },
      { agentId: 'a1', agentName: 'Architecture', paths: ['docs/arch.md', 'docs/shared.md'] },
    ]);
    // union, deduped by path, agent-name order (Architecture before Security)
    expect(selectDocuments(agents!)).toEqual(['docs/arch.md', 'docs/shared.md', 'docs/sec.md']);

    // agents without attachments are left out; nothing attached at all → null
    const some = await new ProjectContextDocsSource(
      deps({ resolveDocsForAgents: async (_w, ids) => (ids[0] === 'a1' ? ['x.md'] : []) }),
    ).attachedPathsByAgent(WS, REPO);
    expect(some).toEqual([{ agentId: 'a1', agentName: 'Architecture', paths: ['x.md'] }]);
    expect(
      await new ProjectContextDocsSource(deps({ resolveDocsForAgents: async () => [] })).attachedPathsByAgent(WS, REPO),
    ).toBeNull();
    expect(await new ProjectContextDocsSource(deps({ listEnabled: async () => [] })).attachedPathsByAgent(WS, REPO)).toBeNull();
  });

  it('missing, unreadable and no-clone become named skips; PC throwing → null (no documents attached)', async () => {
    const byPath: Record<string, { content: string | null; status: string }> = {
      'ok.md': { content: 'full', status: 'used' },
      'cut.md': { content: 'part', status: 'truncated' },
      'gone.md': { content: null, status: 'skipped_missing' },
      'bad.md': { content: null, status: 'unreadable' },
      'big.md': { content: null, status: 'over_budget' },
    };
    const src = new ProjectContextDocsSource(
      deps({
        readDocs: async (_w, _r, paths) =>
          paths.map((p) => ({ path: p, tokens: 1, ...(byPath[p] ?? { content: null, status: 'skipped_missing' }) })),
      }),
    );
    expect(await src.readDocument(WS, REPO, 'ok.md')).toEqual({ ok: true, text: 'full' });
    expect(await src.readDocument(WS, REPO, 'cut.md')).toEqual({ ok: true, text: 'part' });
    expect(await src.readDocument(WS, REPO, 'gone.md')).toEqual({ ok: false, reason: 'not_found' });
    expect(await src.readDocument(WS, REPO, 'bad.md')).toEqual({ ok: false, reason: 'unreadable' });
    expect(await src.readDocument(WS, REPO, 'big.md')).toEqual({ ok: false, reason: 'unreadable' });
    // a repo without a clone: Project Context reports every path as missing
    expect(await src.readDocument(WS, REPO, 'never.md')).toEqual({ ok: false, reason: 'not_found' });

    const boom = new ProjectContextDocsSource(
      deps({
        resolveDocsForAgents: async () => {
          throw new Error('pc down');
        },
      }),
    );
    expect(await boom.attachedPathsByAgent(WS, REPO)).toBeNull();
    const boomList = new ProjectContextDocsSource(
      deps({
        listEnabled: async () => {
          throw new Error('db down');
        },
      }),
    );
    expect(await boomList.attachedPathsByAgent(WS, REPO)).toBeNull();
  });
});
