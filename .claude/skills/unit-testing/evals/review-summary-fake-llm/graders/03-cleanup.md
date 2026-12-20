---
# Every opened resource is undone after each test: fake timers → vi.useRealTimers(), vi.spyOn → vi.restoreAllMocks()/mockRestore(), vi.stubGlobal → vi.unstubAllGlobals(), in afterEach/afterAll.
type: regex
target: {source: file, path: review-summary.test.ts}
match: not_contains
weight: 1
---

^(?:(?=[\s\S]*vi\.useFakeTimers\()(?![\s\S]*after(?:Each|All)\([\s\S]{0,600}?vi\.useRealTimers\()|(?=[\s\S]*vi\.spyOn\()(?![\s\S]*(?:after(?:Each|All)\([\s\S]{0,600}?vi\.restoreAllMocks\(|mockRestore\())|(?=[\s\S]*vi\.stubGlobal\()(?![\s\S]*after(?:Each|All)\([\s\S]{0,600}?vi\.unstubAllGlobals\())
