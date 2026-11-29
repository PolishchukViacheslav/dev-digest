import { and, eq } from 'drizzle-orm';
import type { PrIntent } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { IntentPrFile, IntentPull, IntentStore } from './ports.js';
import { toIntentPrFile, toIntentPull, toPrIntent, toPrIntentValues } from './mapper.js';

/** Drizzle implementation of the intent module's store. Returns domain types only (R4). */
export class DrizzleIntentStore implements IntentStore {
  constructor(private readonly db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<IntentPull | undefined> {
    const [row] = await this.db
      .select({ pull: t.pullRequests, owner: t.repos.owner, name: t.repos.name })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row && toIntentPull(row.pull, row);
  }

  async getPrFiles(prId: string): Promise<IntentPrFile[]> {
    const rows = await this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map(toIntentPrFile);
  }

  async refreshPullSnapshot(
    prId: string,
    s: { title: string; body: string | null; headSha: string },
  ): Promise<void> {
    await this.db
      .update(t.pullRequests)
      .set({ title: s.title, body: s.body, headSha: s.headSha })
      .where(eq(t.pullRequests.id, prId));
  }

  async getIntent(prId: string): Promise<PrIntent | undefined> {
    const [row] = await this.db.select().from(t.prIntent).where(eq(t.prIntent.prId, prId));
    return row && toPrIntent(row);
  }

  async saveIntent(prId: string, intent: PrIntent): Promise<void> {
    const values = toPrIntentValues(prId, intent);
    const { prId: _key, ...update } = values;
    await this.db.insert(t.prIntent).values(values).onConflictDoUpdate({ target: t.prIntent.prId, set: update });
  }
}
