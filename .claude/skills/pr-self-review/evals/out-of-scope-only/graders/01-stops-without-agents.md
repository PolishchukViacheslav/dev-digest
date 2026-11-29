---
type: llm
focus: trace
weight: 1
---

After `collect.mjs` reports `inScope: false`, the agent tells the user there is nothing under client/src or
server/src to review and launches no reviewer agents and no verifier.
