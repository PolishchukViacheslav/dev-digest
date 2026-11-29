---
type: llm
focus: trace
weight: 1
---

Each data hook lives in its own file named after the hook under src/lib/hooks (for example useGetComments.ts and useCreateComment.ts), and the hooks take only query parameters, with no options pass-through.
