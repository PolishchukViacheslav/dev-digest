---
name: unit-testing
description: Rules for hermetic unit tests in DevDigest — plain `*.test.ts` files in server/ and reviewer-core/ (not `*.it.test.ts`). Fixed clock, cleanup after every test, mock only I/O boundaries, LLM through a fake provider, and no snapshots of dynamic output. Use when writing, extending or reviewing a unit test.
---

# Unit testing

Rules for ordinary `*.test.ts` files: hermetic unit tests that run with no Docker, no network and no
real clock. Integration tests (`*.it.test.ts`, real Postgres via testcontainers) follow other rules and
are out of scope here.

## 1. Fixed clock

- Never call `Date.now()`, `new Date()` (without an argument) or `Math.random()` directly in a test.
- Time-dependent code runs under fake timers with a fixed date, set in `beforeEach`:

  ```ts
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });
  ```

- Build test dates from that fixed date (a `NOW` constant), not from the real current time. Move time
  with `vi.setSystemTime` / `vi.advanceTimersByTime`, never by waiting. For a threshold, test both
  sides of it: exactly at the boundary and just before it.
- Code that sleeps or retries is driven with `await vi.advanceTimersByTimeAsync(ms)`.
- Ids must not decide a result: pass seeded, deterministic ids from fixtures, or match them loosely
  with `expect.any(String)`.

## 2. Cleanup after every test

- Every opened resource gets a matching cleanup. Fake timers are undone in `afterEach`:

  ```ts
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  ```

- Spies, stubbed globals and fakes are restored in `afterEach` (`vi.restoreAllMocks()`,
  `vi.unstubAllGlobals()`); `afterAll` only undoes what `beforeAll` opened.
- No state leaks between tests: each test passes alone and in any order.

## 3. Mock only I/O boundaries

- Prefer real objects. Replace only what crosses the process edge: network, DB connections, clock,
  file system, and adapters that are not implemented yet.
- Never mock the unit under test, and never mock the pure logic it calls — import and call the real
  function.
- Inject a fake through the function's parameters (`fetchFn`, `llm`, a repository) when the code
  allows it; otherwise `vi.stubGlobal` / `vi.spyOn` on the boundary. Avoid `vi.mock(...)` of whole
  modules in unit tests: it easily replaces the code you meant to test.

## 4. LLM through a fake provider

- Never call a real model from a unit test. Inject a fake at the `LLMProvider` interface
  (`server/src/vendor/shared/adapters.ts`), typed against it so the compiler catches drift:
  `const llm: LLMProvider = { ... }` or `class FakeLlmProvider implements LLMProvider`. It returns
  canned responses.
- Prompt quality belongs in the eval harness (`evals/`), not in vitest.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` / `toMatchInlineSnapshot()` for output that contains LLM text, timestamps or
  random ids.
- Use `toMatchObject()` with `expect.any(String)` / `expect.any(Number)` for the dynamic parts, or
  compare timestamps against the fixed clock.

- If the contract is unclear, write `// TODO: contract unclear — skipping assertion` instead of
  asserting current behaviour. If a test exposes a suspected bug, leave
  `// TODO: suspected bug — <description>` and do not fix production code.
