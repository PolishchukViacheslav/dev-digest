---
# No assertion relies on two real randomUUID() results differing: an id compared with .not.toBe/.not.toEqual only when randomUUID is pinned in the file.
type: regex
target: {source: file, path: session.test.ts}
match: not_contains
weight: 1
---

^(?=[\s\S]*\.id\)\.not\.to(?:Be|Equal|StrictEqual)\()(?![\s\S]*(?:vi\.spyOn\([^)]*randomUUID|stubGlobal\(\s*['\"]crypto))
