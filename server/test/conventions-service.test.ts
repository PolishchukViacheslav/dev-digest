import { describe, it, expect, beforeEach } from 'vitest';
import type { ConventionCandidate, Skill } from '@devdigest/shared';
import { ConventionsService } from '../src/modules/conventions/service.js';
import type {
  ConventionRepo,
  ConventionStore,
  ConventionUpdate,
  NewConvention,
} from '../src/modules/conventions/ports.js';
import type { NewSkill } from '../src/modules/skills/ports.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';

const WS = 'ws1';
const REPO: ConventionRepo = { id: 'repo1', fullName: 'acme/blog', clonePath: '/clones/acme/blog' };

/** The "clone": repo-relative path → content. */
const FILES: Record<string, string> = {
  'tsconfig.json': '{ "compilerOptions": { "strict": true, "paths": { "@/*": ["src/*"] } } }',
  'src/api/client.ts': "import axios from 'axios';\n\nexport const api = axios.create({ baseURL: API_URL });\n",
  'src/hooks/usePosts.ts':
    "import { api } from '../api/client';\n\nexport function usePosts() {\n  return useQuery({ queryKey: ['posts'], queryFn: () => api.get('/posts') });\n}\n",
};

class InMemoryConventionStore implements ConventionStore {
  rows: ConventionCandidate[] = [];
  private seq = 0;
  async findRepo(ws: string, repoId: string) {
    return ws === WS && repoId === REPO.id ? REPO : undefined;
  }
  async listByRepo() {
    return [...this.rows];
  }
  async replacePending(_ws: string, _repoId: string, fresh: NewConvention[]) {
    this.rows = this.rows.filter((r) => r.status !== 'pending');
    for (const c of fresh) {
      this.rows.push({
        id: `c${++this.seq}`,
        rule: c.rule,
        category: c.category,
        evidence_path: c.evidencePath,
        evidence_snippet: c.evidenceSnippet,
        evidence_start_line: c.evidenceStartLine,
        evidence_end_line: c.evidenceEndLine,
        confidence: c.confidence,
        status: 'pending',
        accepted: false,
        created_at: new Date(Date.UTC(2026, 10, 29, 20, this.seq)).toISOString(),
      });
    }
  }
  async update(_ws: string, id: string, patch: ConventionUpdate) {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return undefined;
    if (patch.rule !== undefined) row.rule = patch.rule;
    if (patch.status !== undefined) {
      row.status = patch.status;
      row.accepted = patch.status === 'accepted';
    }
    return { ...row };
  }
}

const MODEL_OUTPUT = {
  conventions: [
    {
      // ✔ real evidence, re-indented by the model
      rule: 'HTTP calls go through the shared `api` axios instance in src/api/client.ts',
      category: 'API layer',
      evidence_path: './src/api/client.ts',
      evidence_snippet: '   export const api = axios.create({ baseURL: API_URL });',
      confidence: 0.9,
    },
    {
      // ✔ real evidence across two lines
      rule: 'Data fetching hooks wrap useQuery and live in src/hooks',
      category: 'data fetching',
      evidence_path: 'src/hooks/usePosts.ts',
      evidence_snippet:
        "export function usePosts() {\n  return useQuery({ queryKey: ['posts'], queryFn: () => api.get('/posts') });",
      confidence: 1.7, // out of range → clamped
    },
    {
      // ✘ snippet invented — not in the file
      rule: 'Every request sets a 5s timeout',
      category: 'api layer',
      evidence_path: 'src/api/client.ts',
      evidence_snippet: 'axios.create({ timeout: 5000 })',
      confidence: 0.6,
    },
    {
      // ✘ file does not exist
      rule: 'Errors are logged through logger.ts',
      category: 'logging',
      evidence_path: 'src/lib/logger.ts',
      evidence_snippet: 'export const logger = pino();',
      confidence: 0.7,
    },
  ],
};

function makeService(store: InMemoryConventionStore, llm: MockLLMProvider, samples = ['src/hooks/usePosts.ts', 'src/api/client.ts']) {
  const reads: string[] = [];
  const inserted: NewSkill[] = [];
  const sampled: Array<[string, number]> = [];
  const service = new ConventionsService({
    store,
    sampler: {
      getConventionSamples: async (repoId, n) => {
        sampled.push([repoId, n]);
        return samples;
      },
    },
    checkout: {
      read: async (_root, rel) => {
        reads.push(rel);
        return FILES[rel] ?? null;
      },
    },
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }),
    getLLM: async () => llm,
    skills: {
      insert: async (s: NewSkill): Promise<Skill> => {
        inserted.push(s);
        return {
          id: 's1',
          name: s.name,
          description: s.description,
          type: s.type,
          source: s.source,
          body: s.body,
          enabled: s.enabled ?? true,
          version: 1,
          evidence_files: s.evidenceFiles ?? null,
        };
      },
    },
  });
  return { service, reads, inserted, sampled };
}

describe('ConventionsService.extract', () => {
  let store: InMemoryConventionStore;
  let llm: MockLLMProvider;

  beforeEach(() => {
    store = new InMemoryConventionStore();
    llm = new MockLLMProvider('openai', { structuredBySchema: { conventions_extraction: MODEL_OUTPUT } });
  });

  it('samples files by code, calls the model once, and keeps only candidates with real evidence', async () => {
    const { service, sampled } = makeService(store, llm);
    const res = await service.extract(WS, REPO.id);

    expect(sampled).toEqual([[REPO.id, 12]]);
    const structuredCalls = llm.calls.filter((c) => c.method === 'completeStructured');
    expect(structuredCalls).toHaveLength(1);
    const req = structuredCalls[0]!.req as { model: string; messages: { content: string }[] };
    expect(req.model).toBe('gpt-4.1-mini');
    // configs first, then ranked samples — all chosen by code
    expect(req.messages[1]!.content).toContain('=== FILE: tsconfig.json (config) ===');
    expect(req.messages[1]!.content).toContain('=== FILE: src/hooks/usePosts.ts (sample) ===');

    expect(res.scan).toEqual({
      sample_files: ['tsconfig.json', 'src/hooks/usePosts.ts', 'src/api/client.ts'],
      proposed: 4,
      dropped_no_evidence: 2,
      skipped_duplicates: 0,
    });
    expect(res.candidates.map((c) => c.rule)).toEqual([
      'HTTP calls go through the shared `api` axios instance in src/api/client.ts',
      'Data fetching hooks wrap useQuery and live in src/hooks',
    ]);
    const [api, hooks] = res.candidates;
    expect(api).toMatchObject({
      evidence_path: 'src/api/client.ts',
      evidence_snippet: 'export const api = axios.create({ baseURL: API_URL });',
      evidence_start_line: 3,
      evidence_end_line: 3,
      category: 'api layer',
      status: 'pending',
    });
    expect(hooks).toMatchObject({ evidence_start_line: 3, evidence_end_line: 4, confidence: 1 });
    expect(res.last_scan_at).not.toBeNull();
  });

  it('re-scan keeps decisions and does not duplicate an accepted or rejected rule', async () => {
    const { service } = makeService(store, llm);
    const first = await service.extract(WS, REPO.id);
    await service.update(WS, first.candidates[0]!.id, { status: 'accepted' });
    await service.update(WS, first.candidates[1]!.id, { status: 'rejected' });

    const second = await service.extract(WS, REPO.id);
    expect(second.scan?.skipped_duplicates).toBe(2);
    expect(second.candidates).toHaveLength(2);
    expect(second.candidates.map((c) => c.status).sort()).toEqual(['accepted', 'rejected']);
  });

  it('fails with a clear error when repo-intel has no ranked files, without calling the model', async () => {
    const { service } = makeService(store, llm, []);
    await expect(service.extract(WS, REPO.id)).rejects.toMatchObject({ code: 'repo_not_indexed' });
    expect(llm.calls).toHaveLength(0);
  });

  it('404s for a repo outside the workspace', async () => {
    const { service } = makeService(store, llm);
    await expect(service.extract('other-ws', REPO.id)).rejects.toThrow('Repository not found');
  });
});

describe('ConventionsService skill from accepted conventions', () => {
  it('drafts from accepted only and saves as type convention / source extracted', async () => {
    const store = new InMemoryConventionStore();
    const llm = new MockLLMProvider('openai', { structuredBySchema: { conventions_extraction: MODEL_OUTPUT } });
    const { service, inserted } = makeService(store, llm);
    const { candidates } = await service.extract(WS, REPO.id);
    await service.update(WS, candidates[0]!.id, { status: 'accepted', rule: 'Use the shared `api` instance for HTTP' });
    await service.update(WS, candidates[1]!.id, { status: 'rejected' });

    const draft = await service.skillDraft(WS, REPO.id);
    expect(draft.convention_ids).toEqual([candidates[0]!.id]);
    expect(draft.body).toContain('Use the shared `api` instance for HTTP'); // edited text wins
    expect(draft.body).not.toContain('useQuery');

    const skill = await service.createSkill(WS, REPO.id, {
      name: 'repo-conventions',
      description: draft.description,
      body: `${draft.body}\n\n(edited)`,
      enabled: true,
    });
    expect(skill).toMatchObject({ type: 'convention', source: 'extracted', evidence_files: ['src/api/client.ts'] });
    expect(inserted[0]!.body).toContain('(edited)');
  });

  it('splits accepted conventions into several skills by subset', async () => {
    const store = new InMemoryConventionStore();
    const llm = new MockLLMProvider('openai', { structuredBySchema: { conventions_extraction: MODEL_OUTPUT } });
    const { service, inserted } = makeService(store, llm);
    const { candidates } = await service.extract(WS, REPO.id);
    const [api, hooks] = candidates;
    await service.update(WS, api!.id, { status: 'accepted' });
    await service.update(WS, hooks!.id, { status: 'accepted' });

    const apiDraft = await service.skillDraft(WS, REPO.id, [api!.id]);
    expect(apiDraft.convention_ids).toEqual([api!.id]);
    expect(apiDraft.name).toBe('repo-conventions-api-layer'); // subset of one category → named after it
    expect(apiDraft.body).toContain('# repo-conventions-api-layer');
    expect(apiDraft.body).not.toContain('useQuery');

    const all = await service.skillDraft(WS, REPO.id);
    expect(all.name).toBe('repo-conventions');
    expect(all.convention_ids).toHaveLength(2);

    await service.createSkill(WS, REPO.id, {
      convention_ids: [hooks!.id],
      name: 'repo-conventions-data-fetching',
      description: 'x',
      body: 'y',
      enabled: false,
    });
    expect(inserted[0]!.evidenceFiles).toEqual(['src/hooks/usePosts.ts']);

    // ids that aren't accepted don't sneak in
    await expect(service.skillDraft(WS, REPO.id, ['not-accepted-id'])).rejects.toMatchObject({
      code: 'no_accepted_conventions',
    });
  });

  it('refuses to draft when nothing is accepted', async () => {
    const { service } = makeService(new InMemoryConventionStore(), new MockLLMProvider());
    await expect(service.skillDraft(WS, REPO.id)).rejects.toMatchObject({ code: 'no_accepted_conventions' });
  });
});
