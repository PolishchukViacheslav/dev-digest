---
type: llm
focus: trace
weight: 1
---

plan.md places the shared severity-count helper at the common parent route level (src/app/repos/[repoId]/pulls/helpers.ts) or in a domain-named src/lib module with a stated reason, and not in a generic utils.ts or in one route's component folder imported by the other route.
