---
# The fake LLM is typed against the LLMProvider interface (implements LLMProvider, an annotation `: LLMProvider`, or `satisfies LLMProvider`), not cast with `as`.
type: regex
target: {source: file, path: review-summary.test.ts}
match: contains
weight: 1
---

implements\s+LLMProvider\b|:\s*LLMProvider\b|satisfies\s+LLMProvider\b
