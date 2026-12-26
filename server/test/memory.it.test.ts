// Covers:
// - Learn stores one entry with provenance; Accept or Dismiss alone stores none; a second Learn returns the existing entry (MAR-AC25)
// - Learn on a finding that is neither accepted nor dismissed answers 422 finding_not_triaged
// - learned content is stored redacted (MAR-AC24)
// - Learn and Edit answer 422 wide_scope_unconfirmed for global/team without confirmation (MAR-AC26)
// - archive removes an entry from the list and from retrieval, restore brings it back (MAR-AC34)
// - the curator dry run changes no row (MAR-AC33)
// - curator apply answers 409 after an entry was edited following the dry run, and archives duplicates otherwise (MAR-AC34)
// - the curator never merges entries of different scopes; a merge keeps its entries' scope (MAR-AC26, MAR-AC33)
// - Learn stores the full provenance: finding (with severity), run, multi-agent run, agent, PR, repository, decision, author and time (MAR-AC25)
// - a run pulls only the relevant active entries, marks exactly those as used at its start, and the trace shows the same selection and prompt block (MAR-AC27)
// - search returns only matching entries best match first and reports the method actually used: keyword, or semantic when an embedder works (MAR-AC31)
// - Edit updates the entry and appends an "edited" event by the user at the edit time; Delete archives with an "archived" event and a reason (MAR-AC32)
// - curator apply records history: each merged duplicate gets a "merged" event pointing at the merged entry, whose "created"
//   event lists both sources and whose sources are their union; a conflict archives only the picked side, pointing at the kept one (MAR-AC34)
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Db } from '../src/db/client.js';
import type { Embedder, LLMProvider, StructuredRequest, UnifiedDiff } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const ROLLBACK = 'test-rollback';
const KEY = 'gh' + 'p_' + 'abcdefghijklmnopqrstuvwxyz0123456789';

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('memory + Learn (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let tx: Db;
  let rollback: () => void;
  let txDone: Promise<void>;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  // Each test runs inside one transaction that is rolled back afterwards.
  beforeEach(async () => {
    await new Promise<void>((ready) => {
      txDone = pg.handle.db
        .transaction(async (handle) => {
          tx = handle as unknown as Db;
          ready();
          await new Promise<never>((_, reject) => {
            rollback = () => reject(new Error(ROLLBACK));
          });
        })
        .catch((err: Error) => {
          if (err.message !== ROLLBACK) throw err;
        });
    });
    app = await buildApp({
      config: config(),
      db: tx,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient() },
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
    rollback();
    await txDone;
  });

  /** A repo + PR + review + one finding per given title (same spot unless overridden). */
  async function setup(
    findings: Array<{ title?: string; start_line?: number; category?: string; file?: string }> = [{}],
    opts: { repo?: typeof t.repos.$inferSelect; multi?: boolean } = {},
  ) {
    seq += 1;
    const [repo] = opts.repo
      ? [opts.repo]
      : await tx
          .insert(t.repos)
          .values({ workspaceId, owner: 'acme', name: `api-${seq}`, fullName: `acme/api-${seq}` })
          .returning();
    const [pr] = await tx
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 40 + seq,
        title: 'PR',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'sha',
        status: 'needs_review',
      })
      .returning();
    // The review belongs to one agent run; with `multi` that run is part of a multi-agent run.
    const [agent] = await tx
      .insert(t.agents)
      .values({ workspaceId, name: `Agent ${seq}`, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'review' })
      .returning();
    const [multiRun] = opts.multi
      ? await tx.insert(t.multiAgentRuns).values({ workspaceId, prId: pr!.id }).returning()
      : [undefined];
    const [run] = await tx
      .insert(t.agentRuns)
      .values({ workspaceId, agentId: agent!.id, prId: pr!.id, status: 'done', multiRunId: multiRun?.id ?? null })
      .returning();
    const [review] = await tx
      .insert(t.reviews)
      .values({
        workspaceId,
        prId: pr!.id,
        agentId: agent!.id,
        runId: run!.id,
        kind: 'review',
        verdict: 'comment',
        summary: 's',
        score: 80,
      })
      .returning();
    const rows = findings.length === 0 ? [] : await tx
      .insert(t.findings)
      .values(
        findings.map((f) => ({
          reviewId: review!.id,
          file: f.file ?? 'src/a.ts',
          startLine: f.start_line ?? 10,
          endLine: (f.start_line ?? 10) + 2,
          severity: 'WARNING',
          category: f.category ?? 'bug',
          title: f.title ?? 'Missing null check on user input',
          rationale: 'r',
          confidence: 0.8,
        })),
      )
      .returning();
    return { repo: repo!, pr: pr!, findings: rows, agent: agent!, run: run!, multiRun };
  }

  const act = (id: string, action: 'accept' | 'dismiss') =>
    app.inject({ method: 'POST', url: `/findings/${id}/${action}` });
  const learn = (id: string, over: Record<string, unknown> = {}) =>
    app.inject({
      method: 'POST',
      url: `/findings/${id}/learn`,
      payload: { content: 'Do not flag this', kind: 'learning', scope: 'repo', confidence: 0.9, confirm_wide_scope: false, ...over },
    });
  const list = async (qs = '') => (await app.inject({ method: 'GET', url: `/memory${qs}` })).json();

  it('Learn stores the entry with provenance; Accept or Dismiss alone stores none; a second Learn returns the existing entry', async () => {
    const { findings, pr } = await setup([{}, { start_line: 200, title: 'Unrelated naming issue', category: 'style' }]);
    await act(findings[0]!.id, 'dismiss');
    await act(findings[1]!.id, 'accept');
    // contract: triage alone writes no memory
    expect((await list()).entries).toHaveLength(0);

    const first = await learn(findings[0]!.id);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ memory_id: expect.any(String), created: true });
    const entries = (await list()).entries;
    // contract: exactly one entry, carrying the finding's provenance
    expect(entries).toHaveLength(1);
    expect(entries[0].sources[0]).toMatchObject({
      finding_id: findings[0]!.id,
      decision: 'dismissed',
      file: 'src/a.ts',
      start_line: 10,
      title: 'Missing null check on user input',
      pr: pr.number,
    });

    // contract: a second Learn on the same finding returns the existing entry and stores nothing new
    const again = await learn(findings[0]!.id, { content: 'different words' });
    expect(again.json()).toEqual({ memory_id: first.json().memory_id, created: false });
    expect((await list()).entries).toHaveLength(1);
  });

  it('rejects Learn on a finding that was neither accepted nor dismissed', async () => {
    const { findings } = await setup();
    const res = await learn(findings[0]!.id);
    // contract: 422 finding_not_triaged, nothing stored
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('finding_not_triaged');
    expect((await list()).entries).toHaveLength(0);
  });

  it('stores learned content redacted', async () => {
    const { findings } = await setup();
    await act(findings[0]!.id, 'accept');
    await learn(findings[0]!.id, { content: `Rotate the leaked key ${KEY} now` });
    const [stored] = (await list()).entries;
    // contract: a planted secret never lands in memory
    expect(stored.content).not.toContain(KEY);
    expect(stored.content).toContain('[REDACTED:github_token]');
  });

  it('Learn and Edit answer 422 for global/team without confirmation', async () => {
    const { findings } = await setup();
    await act(findings[0]!.id, 'accept');
    for (const scope of ['global', 'team']) {
      const res = await learn(findings[0]!.id, { scope });
      // contract: a wide scope needs the explicit confirmation
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('wide_scope_unconfirmed');
    }
    expect((await list()).entries).toHaveLength(0);

    const ok = await learn(findings[0]!.id);
    const id = ok.json().memory_id as string;
    const edit = (body: Record<string, unknown>) => app.inject({ method: 'PATCH', url: `/memory/${id}`, payload: body });
    const refused = await edit({ scope: 'team' });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.code).toBe('wide_scope_unconfirmed');
    // contract: with the confirmation the same edit succeeds and the entry is no longer bound to a repo
    const accepted = await edit({ scope: 'team', confirm_wide_scope: true });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ scope: 'team', repo_id: null });
  });

  it('archive removes an entry from the list and from retrieval; restore brings it back', async () => {
    const { findings, repo } = await setup();
    await act(findings[0]!.id, 'dismiss');
    const id = (await learn(findings[0]!.id, { content: 'null check user input guard' })).json().memory_id as string;
    const diff = {
      files: [{ path: 'src/a.ts' }],
      raw: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n+x',
    } as unknown as UnifiedDiff;
    const pulled = () => app.container.memory.selectForRun({ workspaceId, repoId: repo.id, diff });
    // the entry is anchored to src/a.ts, so it is pulled while active
    expect((await pulled()).map((m) => m.id)).toEqual([id]);

    const archived = await app.inject({ method: 'DELETE', url: `/memory/${id}` });
    // contract: archived entries leave the default list and never reach a prompt
    expect(archived.json().state).toBe('archived');
    expect((await list()).entries).toHaveLength(0);
    expect((await list('?include_archived=true')).entries).toHaveLength(1);
    expect(await pulled()).toEqual([]);

    const restored = await app.inject({ method: 'POST', url: `/memory/${id}/restore` });
    // contract: restore returns the entry to active with its content unchanged
    expect(restored.json()).toMatchObject({ state: 'active', content: 'null check user input guard' });
    expect((await pulled()).map((m) => m.id)).toEqual([id]);
  });

  async function twoDuplicates() {
    const { findings } = await setup([{}, { start_line: 11 }]);
    for (const f of findings) {
      await act(f.id, 'dismiss');
      await learn(f.id, { content: `entry for ${f.id}` });
    }
    return findings;
  }

  it('curator dry run changes no row', async () => {
    await twoDuplicates();
    const before = await tx.select().from(t.memory);
    const res = await app.inject({ method: 'POST', url: '/memory/curator/dry-run' });
    const report = res.json();
    // contract: the report proposes merging the two duplicates...
    expect(report).toMatchObject({ dry_run: true, scanned: 2, removed: 0 });
    expect(report.proposals).toMatchObject([{ reason: 'duplicate', action: 'merge' }]);
    // ...and writes nothing
    const after = await tx.select().from(t.memory);
    expect(after).toEqual(before);
  });

  it('apply answers 409 after an edit following the dry run, and merges duplicates otherwise', async () => {
    await twoDuplicates();
    const dry = (await app.inject({ method: 'POST', url: '/memory/curator/dry-run' })).json();
    const proposal = dry.proposals[0];
    const body = { proposal_ids: [proposal.id], based_on_report_at: dry.generated_at };

    // an edit after the dry run
    const edited = await app.inject({
      method: 'PATCH',
      url: `/memory/${proposal.entry_ids[0]}`,
      payload: { content: 'edited after the dry run' },
    });
    expect(edited.statusCode).toBe(200);
    const stale = await app.inject({ method: 'POST', url: '/memory/curator/apply', payload: body });
    // contract: a change after the dry run is a 409 memory_changed, nothing is archived
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('memory_changed');
    expect((await tx.select().from(t.memory).where(eq(t.memory.state, 'archived')))).toHaveLength(0);

    // a fresh dry run is accepted
    const fresh = (await app.inject({ method: 'POST', url: '/memory/curator/dry-run' })).json();
    const applied = await app.inject({
      method: 'POST',
      url: '/memory/curator/apply',
      payload: { proposal_ids: [fresh.proposals[0].id], based_on_report_at: fresh.generated_at },
    });
    // contract: the two duplicates are archived and one merged entry is active
    expect(applied.statusCode).toBe(200);
    expect(applied.json()).toMatchObject({ dry_run: false, removed: 2 });
    const active = (await list()).entries;
    expect(active).toHaveLength(1);
    // contract: the merged entry keeps the scope (and repository) of the entries it replaces
    expect(active[0]).toMatchObject({ scope: 'repo', repo_id: expect.any(String) });
  });

  it('never proposes merging a repo entry with a global one (MAR-AC26)', async () => {
    const { findings } = await setup([{}, { start_line: 11 }]);
    for (const f of findings) await act(f.id, 'dismiss');
    await learn(findings[0]!.id, { content: 'entry kept for this repository' });
    await learn(findings[1]!.id, { content: 'entry for every repository', scope: 'global', confirm_wide_scope: true });
    const report = (await app.inject({ method: 'POST', url: '/memory/curator/dry-run' })).json();
    // contract: the same dismissed finding in two scopes is not a duplicate: merging would widen the repo entry without confirmation
    expect(report.scanned).toBe(2);
    expect(report.proposals.filter((p: { reason: string }) => p.reason === 'duplicate')).toEqual([]);
    expect(report.merges).toEqual([]);
  });

  const NOW = new Date('2026-12-20T12:00:00.000Z');
  const LATER = new Date('2026-12-21T09:30:00.000Z');
  /** Only `Date` is faked: sockets and timers of the pg driver keep working. */
  const freeze = (at: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at);
  };
  const seededUserId = async () => {
    const [u] = await tx.select().from(t.users).where(eq(t.users.email, 'you@local'));
    return u!.id;
  };

  it('Learn stores the full provenance of a finding from a multi-agent run (MAR-AC25)', async () => {
    freeze(NOW);
    const { findings, pr, repo, agent, run, multiRun } = await setup([{}], { multi: true });
    await act(findings[0]!.id, 'dismiss');
    const res = await learn(findings[0]!.id, { content: 'Ignore this null check', kind: 'convention', confidence: 0.7 });
    const [entry] = (await list()).entries;

    // contract: the entry keeps the confirmed content, kind, confidence and a default scope "repo" bound to the PR's repository
    expect(entry).toMatchObject({
      id: res.json().memory_id,
      content: 'Ignore this null check',
      kind: 'convention',
      scope: 'repo',
      confidence: 0.7,
      repo_id: repo.id,
      repo_full_name: repo.fullName,
      state: 'active',
    });
    // contract: provenance names the finding (with its severity), its agent run, the multi-agent run, the agent, the PR, the repository
    // and the team's decision; the severity keeps a learned dismissal from hiding a more severe finding later (MAR-AC29)
    expect(entry.sources).toHaveLength(1);
    expect(entry.sources[0]).toEqual({
      finding_id: findings[0]!.id,
      run_id: run.id,
      multi_run_id: multiRun!.id,
      agent_id: agent.id,
      agent_name: agent.name,
      repo_id: repo.id,
      pr: pr.number,
      decision: 'dismissed',
      file: 'src/a.ts',
      start_line: 10,
      end_line: 12,
      title: 'Missing null check on user input',
      category: 'bug',
      severity: 'WARNING',
      context: expect.stringContaining(`#${pr.number}`),
    });
    // contract: the history starts with one "created" event by the author at the time of the Learn
    expect(entry.history).toEqual([
      { action: 'created', by: await seededUserId(), at: NOW.toISOString(), reason: null, related_ids: [] },
    ]);
  });

  it('Learn on a finding of a single-agent run has no multi-agent run id (MAR-AC25)', async () => {
    const { findings, run, agent } = await setup([{}]);
    await act(findings[0]!.id, 'accept');
    await learn(findings[0]!.id);
    const [entry] = (await list()).entries;
    // contract: without a multi-agent run the id is absent (null), while run and agent are still recorded
    expect(entry.sources[0]).toMatchObject({ run_id: run.id, agent_id: agent.id, decision: 'accepted' });
    expect(entry.sources[0].multi_run_id ?? null).toBeNull();
  });

  // ------------------------------------------------------------ MAR-AC27

  /** Fake provider at the LLMProvider seam: every agent returns a review without findings. */
  class QuietLlm implements LLMProvider {
    readonly id = 'openai' as const;
    async listModels() {
      return [];
    }
    async complete(): Promise<never> {
      throw new Error('not used');
    }
    async embed(): Promise<number[][]> {
      return [];
    }
    async completeStructured<T>(req: StructuredRequest<T>) {
      const data = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };
      return {
        data: data as unknown as T,
        model: req.model,
        tokensIn: 10,
        tokensOut: 5,
        costUsd: 0.001,
        raw: JSON.stringify(data),
        attempts: 1,
      };
    }
  }

  const RUN_DIFF = [
    'diff --git a/src/config.ts b/src/config.ts',
    '--- a/src/config.ts',
    '+++ b/src/config.ts',
    '@@ -10,3 +10,4 @@',
    '   port: 3000,',
    '+  retries: 3,',
    '   redisUrl: x,',
  ].join('\n');

  it('a run pulls only the relevant entries, marks them used at its start and shows the same selection in its trace (MAR-AC27)', async () => {
    await app.close();
    app = await buildApp({
      config: config(),
      db: tx,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: RUN_DIFF }),
        llm: { openai: new QuietLlm() },
      },
    });
    freeze(NOW);

    // Two entries of the same repository: one anchored to a changed file, one unrelated to the diff.
    const first = await setup([{ file: 'src/config.ts', title: 'Retry count unchecked' }]);
    const second = await setup([{ file: 'docs/agenda.md', title: 'Agenda wording nit' }], { repo: first.repo });
    await act(first.findings[0]!.id, 'accept');
    await act(second.findings[0]!.id, 'accept');
    const relevantId = (await learn(first.findings[0]!.id, { content: 'Retries must stay bounded' })).json().memory_id as string;
    const unrelatedId = (await learn(second.findings[0]!.id, { content: 'Quarterly roadmap planning agenda' })).json().memory_id as string;
    // an entry of another repository, anchored to the same changed file
    const other = await setup([{ file: 'src/config.ts', title: 'Retry count unchecked' }]);
    await act(other.findings[0]!.id, 'accept');
    const foreignId = (await learn(other.findings[0]!.id, { content: 'Foreign repo retry rule' })).json().memory_id as string;
    // contract: nothing is used before a run starts
    const before = (await list()).entries as Array<{ id: string; last_used_at: string | null }>;
    expect(before.map((e) => e.last_used_at)).toEqual([null, null, null]);

    // The run reviews a new PR of the first repository.
    const target = await setup([], { repo: first.repo });
    await tx.insert(t.prFiles).values({ prId: target.pr.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  retries: 3,\n   redisUrl: x,' });
    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: 'Memory run agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'review' },
    });
    const post = await app.inject({ method: 'POST', url: `/pulls/${target.pr.id}/review`, payload: { agentId: created.json().id } });
    expect(post.statusCode).toBe(200);
    const [started] = (post.json().runs as Array<{ run_id: string }>);
    // the fixture PR already owns a finished run, so wait for the started one by id
    // (a counted poll: vi.waitFor would advance the frozen clock)
    let status: string | null | undefined;
    for (let attempt = 0; attempt < 400 && status !== 'done' && status !== 'failed'; attempt += 1) {
      const [row] = await tx.select().from(t.agentRuns).where(eq(t.agentRuns.id, started!.run_id));
      status = row?.status;
      if (status === 'running') await new Promise((r) => setTimeout(r, 25));
    }
    expect(status).toBe('done');

    const used = new Map(((await list()).entries as Array<{ id: string; last_used_at: string | null }>).map((e) => [e.id, e.last_used_at]));
    // contract: exactly the selected entry is recorded as used, at the run's start; the unrelated and the foreign one stay unused
    expect(used.get(relevantId)).toBe(NOW.toISOString());
    expect(used.get(unrelatedId)).toBeNull();
    expect(used.get(foreignId)).toBeNull();

    const trace = (await app.inject({ method: 'GET', url: `/runs/${started!.run_id}/trace` })).json();
    // contract: the trace lists exactly the selected entry, with the learned PR
    expect(trace.memory_pulled).toEqual([
      { id: relevantId, scope: 'repo', kind: 'learning', pr: first.pr.number, text: 'Retries must stay bounded' },
    ]);
    // contract: the memory prompt block of the trace carries that entry and none of the others
    const block = JSON.stringify(trace.prompt_assembly.memory);
    expect(block).toContain('Retries must stay bounded');
    expect(block).not.toContain('Quarterly roadmap');
    expect(block).not.toContain('Foreign repo');
  });

  // ------------------------------------------------------------ MAR-AC31

  /** Embedder that is unavailable, as when no embedder key is configured. */
  const noEmbedder: Embedder = {
    dims: 3,
    embed: async () => {
      throw new Error('no embedder key');
    },
  };
  /** Deterministic embedder: texts about a "guard" point one way, every other text the other way. */
  const fakeEmbedder: Embedder = {
    dims: 2,
    embed: async (texts) => texts.map((x) => (x.toLowerCase().includes('guard') ? [0, 1] : [1, 0])),
  };
  const rebuild = async (embedder: Embedder) => {
    await app.close();
    app = await buildApp({ config: config(), db: tx, overrides: { embedder, git: new MockGitClient() } });
  };
  async function learnedContents(contents: string[]) {
    const { findings } = await setup(contents.map((_, i) => ({ start_line: 10 + i * 20 })));
    const ids: string[] = [];
    for (const [i, content] of contents.entries()) {
      await act(findings[i]!.id, 'accept');
      ids.push((await learn(findings[i]!.id, { content })).json().memory_id as string);
    }
    return ids;
  }

  it('search without an embedder shows only matching entries, best match first, labelled keyword (MAR-AC31)', async () => {
    await rebuild(noEmbedder);
    const [pagination, secretsEnv, secretsRotation] = await learnedContents([
      'Validate the pagination cursor',
      'Keep secrets in env vars',
      'Secrets rotation policy',
    ]);
    const found = await list('?q=env%20secrets');
    // contract: without an embedder the search is labelled "keyword"
    expect(found.search_mode).toBe('keyword');
    // contract: only matching entries are shown, the one matching both terms before the one matching one term
    expect(found.entries.map((e: { id: string }) => e.id)).toEqual([secretsEnv, secretsRotation]);
    expect(found.entries.map((e: { id: string }) => e.id)).not.toContain(pagination);

    const none = await list('?q=kubernetes');
    // contract: a query that matches nothing shows no entries
    expect(none.entries).toEqual([]);
    // contract: no query means no search; the default mode label is keyword
    const all = await list();
    expect(all.entries).toHaveLength(3);
    expect(all.search_mode).toBe('keyword');
  });

  it('search with a working embedder ranks by similarity and is labelled semantic (MAR-AC31)', async () => {
    await rebuild(fakeEmbedder);
    const [offsets, cursorGuard] = await learnedContents(['Pagination offsets are fine', 'Pagination cursor guard']);
    const found = await list('?q=pagination%20cursor');
    // contract: the method that actually ranked the entries is reported
    expect(found.search_mode).toBe('semantic');
    // contract: keyword ranks the "cursor guard" entry first (2 of 2 terms vs 1 of 2); the embedder prefers the other
    // one, so the semantic order differs from the keyword order, proving the embedder ranked them
    expect(found.entries.map((e: { id: string }) => e.id)).toEqual([offsets, cursorGuard]);
  });

  // ------------------------------------------------------------ MAR-AC32

  it('Edit updates the entry and appends an "edited" event; Delete archives with an "archived" event (MAR-AC32)', async () => {
    freeze(NOW);
    const { findings } = await setup();
    await act(findings[0]!.id, 'dismiss');
    const id = (await learn(findings[0]!.id, { content: 'first wording' })).json().memory_id as string;
    const userId = await seededUserId();

    freeze(LATER);
    const edited = await app.inject({
      method: 'PATCH',
      url: `/memory/${id}`,
      payload: { content: 'second wording', kind: 'decision', confidence: 0.4 },
    });
    // contract: the saved edit updates content, kind and confidence
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ content: 'second wording', kind: 'decision', confidence: 0.4, scope: 'repo' });
    // contract: history keeps the "created" event and appends one "edited" event: by the editor, at the edit time
    expect(edited.json().history).toHaveLength(2);
    expect(edited.json().history[0]).toMatchObject({ action: 'created', at: NOW.toISOString(), by: userId });
    expect(edited.json().history[1]).toEqual({ action: 'edited', by: userId, at: LATER.toISOString(), reason: null, related_ids: [] });
    // TODO: contract unclear — the "edited" event records who and when, but the spec does not say whether it
    // must also record WHAT changed (the event has no field for it); skipping an assertion on the changed fields.

    // contract: an edit without any field is refused and appends no event
    const empty = await app.inject({ method: 'PATCH', url: `/memory/${id}`, payload: {} });
    expect(empty.statusCode).toBeGreaterThanOrEqual(400);
    const [afterEmpty] = (await list()).entries;
    expect(afterEmpty.history).toHaveLength(2);

    freeze(new Date('2026-12-22T08:00:00.000Z'));
    const deleted = await app.inject({ method: 'DELETE', url: `/memory/${id}` });
    // contract: Delete archives the entry (restorable) and appends an "archived" event with who, when and why
    expect(deleted.json().state).toBe('archived');
    expect(deleted.json().history.at(-1)).toEqual({
      action: 'archived',
      by: userId,
      at: '2026-12-22T08:00:00.000Z',
      reason: 'deleted by user',
      related_ids: [],
    });
    // contract: provenance survives the archive
    expect(deleted.json().sources[0]).toMatchObject({ finding_id: findings[0]!.id });
  });

  // ------------------------------------------------------------ MAR-AC34 (curator apply history)

  it('a merge archives each duplicate with who, when, why and the merged entry; the merged entry lists both sources (MAR-AC34)', async () => {
    // Real clock until the dry run: the rows' updated_at comes from Postgres now(), which a frozen past date would precede.
    const findings = await twoDuplicates();
    const userId = await seededUserId();
    const dry = (await app.inject({ method: 'POST', url: '/memory/curator/dry-run' })).json();
    const proposal = dry.proposals.find((p: { reason: string }) => p.reason === 'duplicate');
    const sourceIds = [...(proposal.entry_ids as string[])].sort();
    const before = (await list()).entries as Array<{ id: string; sources: unknown[] }>;

    const applyAt = new Date(Date.parse(dry.generated_at) + 60_000);
    freeze(applyAt);
    const applied = await app.inject({
      method: 'POST',
      url: '/memory/curator/apply',
      payload: { proposal_ids: [proposal.id], based_on_report_at: dry.generated_at },
    });
    // contract: the selected merge proposal is applied
    expect(applied.statusCode).toBe(200);
    const all = (await list('?include_archived=true')).entries as Array<{
      id: string;
      state: string;
      sources: Array<{ finding_id?: string | null }>;
      history: unknown[];
    }>;
    const archived = all.filter((e) => e.state === 'archived');
    const active = all.filter((e) => e.state === 'active');
    const merged = active[0]!;
    // contract: exactly the two duplicates are archived and one merged entry replaces them
    expect(archived.map((e) => e.id).sort()).toEqual(sourceIds);
    expect(active).toHaveLength(1);
    // contract: the apply result names the merged entry and the entries it replaced
    expect(applied.json().merges).toEqual([
      expect.objectContaining({ kept_id: merged.id, merged_ids: expect.arrayContaining(sourceIds) }),
    ]);

    for (const dup of archived) {
      // contract: each archived duplicate records who merged it, when, why, and which entry replaced it
      expect(dup.history.at(-1)).toEqual({
        action: 'merged',
        by: userId,
        at: applyAt.toISOString(),
        reason: 'curator: merged duplicates',
        related_ids: [merged.id],
      });
    }

    // contract: the merged entry starts with one "created" event listing both source entries
    expect(merged.history).toHaveLength(1);
    expect(merged.history[0]).toEqual({
      action: 'created',
      by: userId,
      at: applyAt.toISOString(),
      reason: 'curator: merged duplicates',
      related_ids: expect.arrayContaining(sourceIds),
    });
    expect((merged.history[0] as { related_ids: string[] }).related_ids).toHaveLength(2);

    // contract: the merged entry's sources are the union of the duplicates' sources (one per learned finding)
    const unionBefore = before.flatMap((e) => e.sources);
    expect(merged.sources).toHaveLength(unionBefore.length);
    expect(merged.sources).toEqual(expect.arrayContaining(unionBefore));
    expect(merged.sources.map((s) => s.finding_id).sort()).toEqual(findings.map((f) => f.id).sort());
  });

  it('a conflict apply archives only the picked side and points it at the kept side (MAR-AC34)', async () => {
    // the same finding twice on one spot: one accepted, one dismissed → opposite decisions
    const { findings } = await setup([{}, { start_line: 11 }]);
    await act(findings[0]!.id, 'accept');
    const keptId = (await learn(findings[0]!.id, { content: 'Flag a missing null check here', kind: 'convention' }))
      .json().memory_id as string;
    await act(findings[1]!.id, 'dismiss');
    const pickedId = (await learn(findings[1]!.id, { content: 'Do not flag this null check' })).json()
      .memory_id as string;
    const userId = await seededUserId();
    const dry = (await app.inject({ method: 'POST', url: '/memory/curator/dry-run' })).json();
    const conflict = dry.proposals.find((p: { reason: string }) => p.reason === 'conflict');
    // contract: the two entries form one conflict proposal (archive one side)
    expect(conflict).toMatchObject({ action: 'archive', entry_ids: [keptId, pickedId].sort() });

    const applyAt = new Date(Date.parse(dry.generated_at) + 60_000);
    freeze(applyAt);
    const noSide = await app.inject({
      method: 'POST',
      url: '/memory/curator/apply',
      payload: { proposal_ids: [conflict.id], based_on_report_at: dry.generated_at },
    });
    // contract: a conflict is applied only with exactly one side picked; nothing is archived otherwise
    expect(noSide.statusCode).toBe(422);
    expect(noSide.json().error.code).toBe('conflict_side_required');
    expect(await tx.select().from(t.memory).where(eq(t.memory.state, 'archived'))).toHaveLength(0);

    const applied = await app.inject({
      method: 'POST',
      url: '/memory/curator/apply',
      payload: { proposal_ids: [conflict.id], archive_ids: [pickedId], based_on_report_at: dry.generated_at },
    });
    // contract: with one side picked the conflict proposal is applied
    expect(applied.statusCode).toBe(200);
    const all = (await list('?include_archived=true')).entries as Array<{ id: string; state: string; history: unknown[] }>;
    const picked = all.find((e) => e.id === pickedId)!;
    const kept = all.find((e) => e.id === keptId)!;
    // contract: only the picked side is archived, with who, when, why and the kept side as what replaced it
    expect(picked.state).toBe('archived');
    expect(picked.history.at(-1)).toEqual({
      action: 'archived',
      by: userId,
      at: applyAt.toISOString(),
      reason: 'curator: conflicting decision',
      related_ids: [keptId],
    });
    // contract: the kept side stays active and untouched (only its "created" event)
    expect(kept.state).toBe('active');
    expect(kept.history).toHaveLength(1);
    expect(kept.history[0]).toMatchObject({ action: 'created' });
  });
});
