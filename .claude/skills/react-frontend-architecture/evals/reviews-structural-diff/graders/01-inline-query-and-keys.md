---
type: llm
focus: trace
weight: 1
---

review.md flags that CommentsPanel calls useQuery with an inline queryKey/queryFn and invalidates with a hand-typed key array, and says to move the query into a queryOptions factory used through a hook.
