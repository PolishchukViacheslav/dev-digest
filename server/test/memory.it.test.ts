// Covers:
// - Learn stores one entry with provenance; Accept or Dismiss alone stores none; a second Learn returns the existing entry (MAR-AC25)
// - Learn on a finding that is neither accepted nor dismissed answers 422 finding_not_triaged
// - learned content is stored redacted (MAR-AC24)
// - Learn and Edit answer 422 wide_scope_unconfirmed for global/team without confirmation (MAR-AC26)
// - archive removes an entry from the list and from retrieval, restore brings it back (MAR-AC34)
// - the curator dry run changes no row (MAR-AC33)
// - curator apply answers 409 after an entry was edited following the dry run, and archives duplicates otherwise (MAR-AC34)
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Db } from '../src/db/client.js';
import type { UnifiedDiff } from '@devdigest/shared';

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
    await app.close();
    rollback();
    await txDone;
  });

  /** A repo + PR + review + one finding per given title (same spot unless overridden). */
  async function setup(findings: Array<{ title?: string; start_line?: number; category?: string }> = [{}]) {
    seq += 1;
    const [repo] = await tx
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
    const [review] = await tx
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, kind: 'review', verdict: 'comment', summary: 's', score: 80 })
      .returning();
    const rows = await tx
      .insert(t.findings)
      .values(
        findings.map((f) => ({
          reviewId: review!.id,
          file: 'src/a.ts',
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
    return { repo: repo!, pr: pr!, findings: rows };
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
  });
});
