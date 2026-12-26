// Covers:
// - Reply to author posts exactly one GitHub review comment at the finding's file and line, pinned to the PR head (MAR-AC35)
// - a GitHub failure is surfaced as an error with GitHub's message and nothing is persisted locally (MAR-AC35)
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Db } from '../src/db/client.js';
import type { CreateReviewCommentInput, PrReviewComment, RepoRef } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const ROLLBACK = 'test-rollback';

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** GitHub refuses the comment, as it does for a line outside the diff. */
class RefusingGitHub extends MockGitHubClient {
  override async createReviewComment(
    _repo: RepoRef,
    _n: number,
    _input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    throw new Error('Unprocessable Entity: line could not be resolved');
  }
}

d('Reply to author through the comments route (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let tx: Db;
  let rollback: () => void;
  let txDone: Promise<void>;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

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
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    rollback();
    await txDone;
  });

  async function setup() {
    const [repo] = await tx
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'reply-api', fullName: 'acme/reply-api' })
      .returning();
    const [pr] = await tx
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 12,
        title: 'PR',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'head-sha-1',
        status: 'open',
      })
      .returning();
    const [review] = await tx
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, kind: 'review', verdict: 'comment', summary: 's', score: 80 })
      .returning();
    const [finding] = await tx
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file: 'src/config.ts',
        startLine: 11,
        endLine: 14,
        severity: 'WARNING',
        category: 'bug',
        title: 'Missing null check',
        rationale: 'r',
        confidence: 0.8,
      })
      .returning();
    return { pr: pr!, finding: finding! };
  }

  const counts = async () => ({
    reviews: (await tx.select().from(t.reviews)).length,
    findings: (await tx.select().from(t.findings)).length,
    memory: (await tx.select().from(t.memory)).length,
  });

  const build = (gh: MockGitHubClient) =>
    buildApp({ config: config(), db: tx, overrides: { github: gh, embedder: new MockEmbedder(), git: new MockGitClient() } });

  it('posts one comment at the finding file and line, pinned to the PR head', async () => {
    const gh = new MockGitHubClient();
    app = await build(gh);
    const { pr, finding } = await setup();

    // The same request the Reply form sends: the finding's file and last line, RIGHT side.
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/comments`,
      payload: { path: finding.file, line: finding.endLine, side: 'RIGHT', body: 'Thanks, I will add the check.' },
    });
    // contract: the reply is accepted and returns the created comment
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ path: 'src/config.ts', line: 14, body: 'Thanks, I will add the check.' });
    // contract: exactly one comment is posted to GitHub, on the finding's file and line, at the PR's head commit
    expect(gh.createdComments).toHaveLength(1);
    expect(gh.createdComments[0]).toMatchObject({
      commitId: 'head-sha-1',
      path: 'src/config.ts',
      line: 14,
      side: 'RIGHT',
      body: 'Thanks, I will add the check.',
    });
  });

  it('surfaces GitHub failure as an error and persists nothing', async () => {
    const gh = new RefusingGitHub();
    app = await build(gh);
    const { pr, finding } = await setup();
    const before = await counts();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/comments`,
      payload: { path: finding.file, line: finding.endLine, side: 'RIGHT', body: 'Reply that GitHub refuses' },
    });
    // contract: the failure reaches the client as a 400 whose message carries GitHub's reason, so the form can show it inline
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('github_comment_failed');
    expect(res.json().error.message).toContain('line could not be resolved');
    // contract: nothing was posted and no local row was created or changed
    expect(gh.createdComments).toHaveLength(0);
    expect(await counts()).toEqual(before);
  });
});
