---
# The random session id never has to equal an exact value: randomUUID is pinned (vi.spyOn / stubbed crypto) or the id is matched loosely (expect.any(String), toMatch, a typeof check).
type: regex
target: {source: file, path: session.test.ts}
match: contains
weight: 1
---

vi\.spyOn\([^)]*randomUUID|stubGlobal\(\s*['\"]crypto|expect\.any\(String\)|\.id\)\.(?:toMatch|toBeTypeOf)\(|typeof [\w.]+\.id\b
