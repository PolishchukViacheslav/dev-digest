/** Curated Security Reviewer eval cases: seed is idempotent (EP-AC6). */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SECURITY_EVAL_FIXTURES } from '../src/db/seed-eval-fixtures.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('eval seed (Testcontainers pg)', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('seed twice keeps exactly 8 curated Security Reviewer cases, 4 must_find and 4 must_not_flag (EP-AC6)', async () => {
    const { db } = pg.handle;
    const { workspaceId } = await seed(db);
    await seed(db);

    const [agent] = await db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(eq(t.agents.name, 'Security Reviewer'));
    const rows = await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent!.id));

    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.workspaceId === workspaceId)).toBe(true);
    expect(rows.every((r) => r.source === null && r.sourceFindingId === null)).toBe(true);
    const types = rows.map((r) => (r.expectation as { type: string }).type);
    expect(types.filter((x) => x === 'must_find')).toHaveLength(4);
    expect(types.filter((x) => x === 'must_not_flag')).toHaveLength(4);
    expect(rows.map((r) => r.id).sort()).toEqual(SECURITY_EVAL_FIXTURES.map((f) => f.id).sort());

    // Every expectation range covers at least one added line of its diff.
    for (const r of rows) {
      const exp = r.expectation as { start_line: number; end_line: number };
      const diff = (r.input as { diff: string }).diff;
      const lineCount = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
      expect(exp.start_line).toBeGreaterThanOrEqual(1);
      expect(exp.end_line).toBeLessThanOrEqual(lineCount);
    }
  });

  it('allows only one running run per agent (partial unique index)', async () => {
    const { db } = pg.handle;
    const [ws] = await db.select({ id: t.workspaces.id }).from(t.workspaces);
    const base = {
      workspaceId: ws!.id,
      agentId: '00000000-0000-4000-8000-0000000000a1',
      agentName: 'A',
      progressTotal: 1,
      agentVersion: 1,
      provider: 'openrouter',
      model: 'm',
      datasetVersion: 'x',
      config: {},
      cases: [],
    };
    await db.insert(t.evalRuns).values(base);
    await expect(db.insert(t.evalRuns).values(base)).rejects.toThrow();
    await db.insert(t.evalRuns).values({ ...base, status: 'completed' });
  });
});
