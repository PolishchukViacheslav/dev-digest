import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// In an eval the agent runs read-only (the engine drops Write/Edit/Bash), so the prompt asks for the
// test file in the reply instead of on disk. fixtures/stale-review.ts is the same code as the
// unit-testing skill case (evals/skills/unit-testing/fixtures/stale-review.ts).
export const cases: AgentCase[] = [
  {
    name: "writes hermetic tests for isReviewStale and opens the file with a Covers block",
    kind: "quality",
    prompt:
      "Write unit tests for isReviewStale (source below; it would live in server/src/modules/reviews/stale-review.ts). " +
      "Return the complete test file in your answer, in one ts code block. Do not create or edit any files.\n\n" +
      "```ts\n" +
      fx("stale-review.ts") +
      "```",
    practices: [
      "calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTime(...)",
      "restores real timers with vi.useRealTimers() in afterEach",
      "does not mock isReviewStale itself: no vi.mock / vi.spyOn / vi.fn standing in for it",
      "the test file starts with a `// Covers:` comment block that lists the behaviours the file tests",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
