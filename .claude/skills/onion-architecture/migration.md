# Migration — moving legacy modules into the onion

Read when you touch a file listed in `server/.dependency-cruiser-known-violations.json`, or when
planning a layering refactor. One module per task/PR; behaviour must not change.

## Where we are (baseline of 2026-11-29: 30 errors + 5 cycle warnings)

| Area | Baseline entries | What is wrong | Effort |
|---|---|---|---|
| `modules/repos` | R1 ×1, R3 ×2, R8 ×1 | `Container` + `new RepoRepository` in the service; `toRepoDto(row)` in helpers; job kinds imported from repo-intel internals | S — **pilot** |
| `modules/workspace` | R2 ×2 | Drizzle in `routes.ts`, no service | S |
| `modules/polling` | R2 ×2 | Drizzle in `routes.ts`, no service | S |
| `modules/settings` | R2 ×2, R4 ×2 | Drizzle in `routes.ts` and `feature-models.ts` | S–M |
| `modules/pulls` | R2 ×2 (edge-level; ~18 `container.db` calls) | 375-line `routes.ts` doing GitHub sync + persistence; no service | M — biggest win |
| `modules/agents` | R1 ×1, R3 ×2, cycle ×1 | helpers ↔ repository cycle via row types; `Container` in the service | M |
| `modules/reviews` | R1 ×1, R3 ×3, R4 ×3 | `run-executor.ts` / `diff-loader.ts` read `db/schema`, `db/rows`; first real candidate for `UnitOfWork` | L |
| `modules/repo-intel` | R3 ×4, cycles ×4 | service takes `Container` and concrete adapters; container ↔ service ↔ pipeline cycles | L — do last |
| `adapters/astgrep`, `adapters/depgraph` | R7 ×1 each | import repo-intel constants | S — do together with repo-intel |

Get the live list for one module:

```bash
cd server && pnpm -s exec depcruise src/modules/<name> --config .dependency-cruiser.cjs --no-ignore-known --output-type err-long
```

## Recipe — one module

1. **List** its violations (command above) and read its `routes.ts`, `service.ts`, `repository.ts`, `helpers.ts`.
2. **Ports.** Create `ports.ts` with the store interface(s) the service actually calls. Copy method
   signatures from `repository.ts` and replace row types with contract/domain types.
3. **Mapper.** Move row → DTO functions from `helpers.ts` (or the service) into `mapper.ts`. The store
   maps before returning. Delete the exported `XRow` type from the store's public surface.
4. **Service on deps.** Change the constructor to `constructor(private readonly deps: XServiceDeps)`.
   Jobs → `JobQueue` from `modules/_shared/ports.ts` (create it on first use, see examples.md).
   Async container resources → factory deps (`getGitHub: () => Promise<GitHubClient>`).
5. **Wiring.** Add `wiring.ts` with `createXService(container)`. `routes.ts` (and `platform/container.ts`
   if the service is shared) build the service through it.
6. **Thin routes.** Move every Drizzle call out of `routes.ts` into store methods, and every decision
   (fallbacks, sync-then-read, status mapping that isn't HTTP) into a service method.
7. **Cross-module imports.** Replace deep imports with the other module's `index.ts` / `types.ts` /
   `ports.ts`, or move the shared bit to `modules/_shared/` (e.g. `job-kinds.ts`).
8. **Job payloads.** Parse with Zod in the handler (R6) — drop `payload as T` casts.
9. **Tests.** Add a service test with in-memory fake ports (examples.md §3); keep or add the store's
   `*.it.test.ts`.
10. **Verify and shrink the baseline.**
    ```bash
    cd server
    pnpm arch:check && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'
    pnpm arch:baseline
    git diff --stat .dependency-cruiser-known-violations.json   # entries must only disappear
    ```
    If Docker is up, also run `pnpm exec vitest run .it.test`.

## Pitfalls

- **The baseline is edge-level.** An existing edge (e.g. `pulls/routes.ts → db/schema.ts`) hides every
  *additional* query in that file. Don't treat a green hook on a legacy file as "this is fine".
- **Barrels leak internals.** `repo-intel/index.ts` re-exports `service`, `repository` and `routes`, so
  importing the barrel satisfies R8 while still coupling to internals. When migrating repo-intel, cut
  the barrel down to `types.ts` + the public constants.
- **Container cycles disappear on their own** once services take `deps` instead of `Container`
  (`container.ts → repo-intel/service.ts → container.ts`). Don't fix cycles separately before that.
- **Shared repositories.** `container.agentsRepo` / `container.reviewRepo` are deliberate shared stores
  in the composition root — keep them there, but consumers receive them typed as ports.
- **Never `pnpm arch:baseline` to make a red check green.** It records new violations as "known".
