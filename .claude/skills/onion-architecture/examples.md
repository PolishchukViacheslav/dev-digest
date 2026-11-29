# Examples — Onion Architecture in DevDigest

Read when writing a module, service or store, or when fixing a hook error. Part 1 is the target shape
(the `repos` module, rewritten). Part 2 is bad → good pairs taken from this repo.

## Contents
1. Canonical module: ports → service → store + mapper → wiring → routes
2. Transactions (R5)
3. Testing by ring (R11)
4. Bad → good pairs from the current code

---

## 1. Canonical module (target shape of `modules/repos`)

### `ports.ts` — what the use cases need. Owned by the core, implemented outside (R3, R4)

```ts
import type { Repo } from '@devdigest/shared';

export interface NewRepo {
  workspaceId: string;
  owner: string;
  name: string;
  fullName: string;
  createdBy: string;
}

/** Persistence port for repos. Every read is tenant-scoped by workspaceId. */
export interface RepoStore {
  findByFullName(workspaceId: string, fullName: string): Promise<Repo | undefined>;
  list(workspaceId: string): Promise<Repo[]>;
  getById(workspaceId: string, id: string): Promise<Repo | undefined>;
  insert(input: NewRepo): Promise<Repo>;
  updateClonePath(repoId: string, clonePath: string): Promise<void>;
  remove(workspaceId: string, id: string): Promise<boolean>;
}
```

Ports speak the core's language (`Repo`, `NewRepo`), not Drizzle's, and expose only what the use cases
call — they are shaped by the core's needs, not by the table (Graça).

### `modules/_shared/ports.ts` — server-internal ports several modules share (create on first use)

```ts
export interface JobQueue {
  register(kind: string, handler: (payload: unknown, ctx: { jobId: string }) => Promise<void>): void;
  enqueue(workspaceId: string, kind: string, payload: unknown): Promise<{ id: string }>;
}
```

`platform/jobs.ts` `JobRunner` already matches this structurally — no adapter class needed.

### `service.ts` — use cases; sees only ports, domain and the shared kernel (R3, R6)

```ts
import { z } from 'zod';
import type { GitClient, Repo } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { JobQueue } from '../_shared/ports.js';
import type { RepoStore } from './ports.js';
import { parseRepoUrl, canonicalCloneUrl, isValidRepoRef } from './helpers.js';
import { CLONE_JOB_KIND, CLONE_DEPTH } from './constants.js';

const CloneJobPayload = z.object({ repoId: z.string().uuid(), owner: z.string(), name: z.string() });

export interface RepoServiceDeps {
  repos: RepoStore;
  jobs: JobQueue;
  git: GitClient;
}

export class RepoService {
  constructor(private readonly deps: RepoServiceDeps) {
    // The job handler is a driving adapter: parse first (R6). Rows enqueued long ago may carry anything.
    deps.jobs.register(CLONE_JOB_KIND, (raw) => this.runCloneJob(CloneJobPayload.parse(raw)));
  }

  async add(workspaceId: string, userId: string, url: string): Promise<{ repo: Repo; created: boolean }> {
    const { owner, name } = parseRepoUrl(url); // domain rule
    const fullName = `${owner}/${name}`;
    const existing = await this.deps.repos.findByFullName(workspaceId, fullName);
    if (existing) return { repo: existing, created: false };

    const repo = await this.deps.repos.insert({ workspaceId, owner, name, fullName, createdBy: userId });
    await this.deps.jobs.enqueue(workspaceId, CLONE_JOB_KIND, { repoId: repo.id, owner, name });
    return { repo, created: true };
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    if (!(await this.deps.repos.remove(workspaceId, id))) throw new NotFoundError('Repo not found');
  }

  private async runCloneJob({ repoId, owner, name }: z.infer<typeof CloneJobPayload>): Promise<void> {
    if (!isValidRepoRef(owner, name)) throw new AppError('invalid_repo_url', `Refusing to clone '${owner}/${name}'`, 400);
    const { path } = await this.deps.git.clone({ owner, name }, canonicalCloneUrl(owner, name), { depth: CLONE_DEPTH });
    await this.deps.repos.updateClonePath(repoId, path);
  }
}
```

Async container resources (`container.github()`, `container.llm(id)`) become factory deps:
`getGitHub: () => Promise<GitHubClient>`.

### `mapper.ts` + `repository.ts` — the only files that see Drizzle (R4)

```ts
// mapper.ts — moved here from helpers.ts (it was R1's baseline violation)
import type { Repo } from '@devdigest/shared';
import type * as t from '../../db/schema.js';

export type RepoRow = typeof t.repos.$inferSelect;

export function toRepo(row: RepoRow): Repo {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    owner: row.owner,
    name: row.name,
    full_name: row.fullName,
    default_branch: row.defaultBranch,
    clone_path: row.clonePath,
    last_polled_at: row.lastPolledAt?.toISOString() ?? null,
    created_by: row.createdBy,
  };
}
```

```ts
// repository.ts
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { NewRepo, RepoStore } from './ports.js';
import { toRepo } from './mapper.js';

export class DrizzleRepoStore implements RepoStore {
  constructor(private readonly db: Db) {}

  async list(workspaceId: string) {
    const rows = await this.db.select().from(t.repos).where(eq(t.repos.workspaceId, workspaceId));
    return rows.map(toRepo); // rows never leave this file
  }

  async getById(workspaceId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, id)));
    return row && toRepo(row);
  }
  // …insert / findByFullName / updateClonePath / remove the same way
}
```

### `wiring.ts` — the module's composition root

```ts
import type { Container } from '../../platform/container.js';
import { RepoService } from './service.js';
import { DrizzleRepoStore } from './repository.js';

/** The only place that knows both the service and its concrete stores. */
export function createRepoService(c: Container): RepoService {
  return new RepoService({ repos: new DrizzleRepoStore(c.db), jobs: c.jobs, git: c.git });
}
```

A store used by several modules (today `container.agentsRepo`, `container.reviewRepo`) stays a
`Container` getter, and each consumer receives it as a port through its own `wiring.ts`.

### `routes.ts` — driving adapter (R2)

```ts
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { RepoInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { createRepoService } from './wiring.js';

export default async function reposRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createRepoService(app.container);

  app.post('/repos', { schema: { body: RepoInput } }, async (req, reply) => {
    const { workspaceId, userId } = await getContext(app.container, req);
    const { repo, created } = await service.add(workspaceId, userId, req.body.url);
    reply.status(created ? 201 : 200);
    return repo;
  });

  app.delete('/repos/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    await service.remove(workspaceId, req.params.id);
    return { deleted: req.params.id };
  });
}
```

---

## 2. Transactions (R5) — the use case owns the boundary, infra owns Drizzle

No module uses `db.transaction` yet; the first multi-write use case (e.g. persisting a review plus
its findings) should look like this.

```ts
// ports.ts
export interface ReviewStores { reviews: ReviewStore; findings: FindingStore }
export interface ReviewUnitOfWork {
  run<T>(work: (stores: ReviewStores) => Promise<T>): Promise<T>;
}

// service.ts — decides WHAT is atomic, knows nothing about Drizzle
await this.deps.uow.run(async ({ reviews, findings }) => {
  const review = await reviews.insert(draft);
  await findings.insertMany(review.id, kept);
});

// repository.ts — the only place that sees Drizzle's transaction type
type DbOrTx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export class DrizzleReviewStore implements ReviewStore {
  constructor(private readonly db: DbOrTx) {}
  // …
}

export class DrizzleReviewUnitOfWork implements ReviewUnitOfWork {
  constructor(private readonly db: Db) {}
  run<T>(work: (stores: ReviewStores) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({ reviews: new DrizzleReviewStore(tx), findings: new DrizzleFindingStore(tx) }),
    );
  }
}
```

Stores built on `tx` make "every query inside the tx goes through `tx`" true by construction.
For a fake in tests, `run: (work) => work(inMemoryStores)` is enough.

---

## 3. Testing by ring (R11)

```ts
// test/repos-service.test.ts — plain unit test, no Docker, no Fastify
import { describe, it, expect } from 'vitest';
import type { Repo } from '@devdigest/shared';
import { RepoService } from '../src/modules/repos/service.js';
import type { NewRepo, RepoStore } from '../src/modules/repos/ports.js';
import { MockGitClient } from '../src/adapters/mocks.js';

class InMemoryRepoStore implements RepoStore {
  rows: Repo[] = [];
  async findByFullName(ws: string, fullName: string) {
    return this.rows.find((r) => r.workspace_id === ws && r.full_name === fullName);
  }
  async insert(n: NewRepo) {
    const repo: Repo = { id: crypto.randomUUID(), workspace_id: n.workspaceId, owner: n.owner, name: n.name,
      full_name: n.fullName, default_branch: 'main', clone_path: null, last_polled_at: null, created_by: n.createdBy };
    this.rows.push(repo);
    return repo;
  }
  // …remaining methods
}

describe('RepoService.add', () => {
  it('dedupes by owner/name inside a workspace and enqueues one clone', async () => {
    const enqueued: string[] = [];
    const jobs = { register: () => {}, enqueue: async (_ws: string, kind: string) => (enqueued.push(kind), { id: 'j1' }) };
    const svc = new RepoService({ repos: new InMemoryRepoStore(), jobs, git: new MockGitClient() });

    const first = await svc.add('ws1', 'u1', 'https://github.com/acme/widgets');
    const second = await svc.add('ws1', 'u1', 'https://github.com/acme/widgets.git');

    expect(first.created).toBe(true);
    expect(second).toEqual({ repo: first.repo, created: false });
    expect(enqueued).toEqual(['clone']);
  });
});
```

- Domain (`helpers.ts`, `domain.ts`): pure input → output, like `test/repos-url.test.ts` today.
- Store (`DrizzleRepoStore`): `*.it.test.ts` with `test/helpers/pg.ts` (real Postgres via Testcontainers).
- Route: one `app.inject` smoke test per endpoint is enough once the service is covered.

---

## 4. Bad → good pairs from the current code

Each row is a real baseline entry (2026-11-29). Line numbers drift — search for the quoted code.

| Rule | Bad (today) | Good |
|---|---|---|
| R2 | `pulls/routes.ts:26-60` — `GET /repos/:id/pulls` selects the repo with Drizzle, calls GitHub, then upserts every PR row inside the route handler. | `PullService.syncAndList(workspaceId, repoId)` with ports `PullStore` + `getGitHub`; the route becomes `getContext` + one call. The "serve persisted PRs when GitHub is down" fallback is a use-case decision → it moves into the service. |
| R3 | `repos/service.ts:32-33` — `constructor(private container: Container) { this.repo = new RepoRepository(container.db) }` | `constructor(private readonly deps: RepoServiceDeps)` + `wiring.ts` (section 1). |
| R4 | `repos/repository.ts:10,24` — `export type RepoRow = typeof t.repos.$inferSelect`, returned to the service. | Store returns `Repo`; `RepoRow` lives in `mapper.ts` and stays inside infra. |
| R1 | `repos/helpers.ts:2,109` — the domain file imports `db/schema` to type `toRepoDto(row)`. Same shape: `agents/helpers.ts` and `reviews/helpers.ts` import row types from `./repository.js`. | Move row→DTO functions to `mapper.ts`; keep only pure rules (`parseRepoUrl`, `isValidRepoRef`) in `helpers.ts`. |
| R6 | `repos/service.ts:43` — `await this.runCloneJob(payload as CloneJobPayload)`; the surrounding comment even warns that old job rows may carry arbitrary data. | `CloneJobPayload.parse(raw)` as the handler's first line (section 1). |
| R8 | `repos/service.ts:10` — `import { INDEX_JOB_KIND, REFRESH_JOB_KIND } from '../repo-intel/constants.js'` | Job kinds that cross modules go to `modules/_shared/job-kinds.ts` (or repo-intel's public `types.ts`). |
| R7 | `adapters/astgrep/index.ts:25`, `adapters/depgraph/index.ts` — import `SUPPORTED_EXT` / `MAX_SIGNATURE_CHARS` from `modules/repo-intel/constants.js`. | Pass them as constructor options from the container, or move them to the adapter's own constants. |
| R3 | `repo-intel/service.ts` imports `adapters/astgrep` and `adapters/codeindex/extract` directly. | Declare the needed capability as a port (`SymbolExtractor`), implement it in the adapter, inject through `wiring.ts`/Container. |

**Already right — copy these:** route-level Zod `schema` + `withTypeProvider<ZodTypeProvider>()` (R6);
`vendor/shared/adapters.ts` + `ContainerOverrides` + `adapters/mocks.ts` (R7); the `RepoIntel` facade in
`repo-intel/types.ts` as the one surface other modules code against (R8); the thin handlers in
`repos/routes.ts` (R2).
