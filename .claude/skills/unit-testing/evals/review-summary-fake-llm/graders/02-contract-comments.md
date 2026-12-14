---
# Every expect(...) has a comment with the expected behaviour on the line directly above it (consecutive expects under one comment count as one group).
type: regex
target: {source: file, path: review-summary.test.ts}
match: not_contains
flags: m
weight: 1
---

^(?![ \t]*(?://|/?\*|\)|\]|\.|(?:await\s+)?expect\b))[^\n]*\S[^\n]*\n(?:[ \t]*\n)*[ \t]*(?:await\s+)?expect(?:\.\w+)?\(
