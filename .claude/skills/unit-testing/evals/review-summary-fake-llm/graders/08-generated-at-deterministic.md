---
# generatedAt never depends on the real clock: time is pinned with vi.setSystemTime(...) or generatedAt is matched loosely (expect.any(String), toMatch).
type: regex
target: {source: file, path: review-summary.test.ts}
match: contains
weight: 1
---

vi\.setSystemTime\(|generatedAt[^\n]*expect\.any\(String\)|generatedAt\)\.(?:toMatch|toBeTypeOf)\(
