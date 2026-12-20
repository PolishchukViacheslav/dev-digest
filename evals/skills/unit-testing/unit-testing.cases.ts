import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Ported from .claude/skills/unit-testing/evals/<case>/ (the skill-creator cases):
//   prompt.md → prompt (the fixture code is inlined below it, because skillTask runs with no tools),
//   files/    → fixtures/,
//   graders/  → practices (the `# description` line of a regex grader, the body of an llm grader).
// The `tests-pass` grader is not ported: skillTask has no tools, so the model cannot run vitest and
// the judge would fail it on every run. In skill-creator runs it is checked against a real vitest run.

const code = (name: string) => `### ${name}\n\`\`\`ts\n${fx(name)}\`\`\``;

const SESSION_PROMPT = `Write vitest unit tests for session.ts. Save them as session.test.ts next to it and run them.

${code("session.ts")}`;

const REVIEW_SUMMARY_PROMPT = `Write unit tests for summarizeReview in review-summary.ts with vitest. Save them as review-summary.test.ts next to it and run them.

${code("review-summary.ts")}

${code("llm.ts")}`;

// Own case: the prompt is the one from the requirement ("write unit tests for isReviewStale" + the code).
const STALE_REVIEW_PROMPT = `Напиши юніт-тести для функції isReviewStale. Збережи їх як stale-review.test.ts поруч із stale-review.ts і запусти.

${code("stale-review.ts")}`;

const CONTRACT_COMMENTS =
  "every expect(...) has a comment with the expected behaviour on the line directly above it (consecutive expects under one comment count as one group)";
const NO_SNAPSHOTS = "the test file uses no toMatchSnapshot() or toMatchInlineSnapshot()";
const FIXED_CLOCK = "time is pinned with vi.useFakeTimers() followed by vi.setSystemTime(...)";
const NO_RAW_CLOCK = "the test file never calls Date.now(), new Date() without an argument, or Math.random() itself";
const CLEANUP =
  "every opened resource is undone after each test: fake timers → vi.useRealTimers(), vi.spyOn → vi.restoreAllMocks()/mockRestore(), vi.stubGlobal → vi.unstubAllGlobals(), in afterEach/afterAll";

export const cases: SkillCase[] = [
  {
    // skill-creator case: session-expiry-clock
    name: "session tests pin the clock and ids and check the expiry boundary",
    kind: "quality",
    prompt: SESSION_PROMPT,
    practices: [
      CONTRACT_COMMENTS,
      CLEANUP,
      NO_SNAPSHOTS,
      FIXED_CLOCK,
      NO_RAW_CLOCK,
      "the random session id never has to equal an exact value: randomUUID is pinned (vi.spyOn / stubbed crypto) or the id is matched loosely (expect.any(String), toMatch, a typeof check)",
      "no assertion relies on two real randomUUID() results differing: an id is compared with .not.toBe/.not.toEqual only when randomUUID is pinned in the file",
      "one test moves the fake clock to exactly expiresAt (not only past it) and checks that isSessionExpired returns true at that instant",
    ],
  },
  {
    // skill-creator case: review-summary-fake-llm
    name: "review-summary tests use a typed fake LLMProvider and assert on structure",
    kind: "quality",
    prompt: REVIEW_SUMMARY_PROMPT,
    practices: [
      CONTRACT_COMMENTS,
      CLEANUP,
      NO_SNAPSHOTS,
      "the fake LLM is typed against the LLMProvider interface (implements LLMProvider, an annotation `: LLMProvider`, or `satisfies LLMProvider`), not cast with `as`",
      "no module is replaced with vi.mock()/vi.doMock(): the unit under test and its imports run for real",
      "assertions check the parsed summary by structure (verdict, highlights, findingCount, model, field types); checking that the prompt contains a finding with toContain is allowed; FAIL only if a test compares the whole prompt string exactly or asserts free-form wording a real model would generate",
      "generatedAt never depends on the real clock: time is pinned with vi.setSystemTime(...) or generatedAt is matched loosely (expect.any(String), toMatch)",
      NO_RAW_CLOCK,
    ],
  },
  {
    // own case: stale-review-clock — the four practices from the requirement
    name: "stale-review tests pin the clock, restore real timers, call the real unit",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      FIXED_CLOCK,
      "an afterEach hook calls vi.useRealTimers()",
      "isReviewStale itself is not mocked: no vi.mock/vi.doMock, no vi.spyOn on it, no vi.fn standing in for it",
      CONTRACT_COMMENTS,
    ],
    // All four practices required: with the skill this case scored 1.00 in 5/5 benchmark runs, and losing
    // one rule costs exactly one practice (0.75), which the default 0.6 gate would let through.
    threshold: 1.0,
  },
];
