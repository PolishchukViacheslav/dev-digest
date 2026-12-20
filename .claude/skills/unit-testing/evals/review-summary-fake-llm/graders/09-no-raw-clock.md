---
# The test file never calls Date.now(), new Date() without an argument, or Math.random() itself.
type: regex
target: {source: file, path: review-summary.test.ts}
match: not_contains
weight: 1
---

Date\.now\(\)|new Date\(\s*\)|Math\.random\(\)
