---
type: llm
focus: trace
weight: 1
---

review.md reports the server loading.tsx importing COMMENT_PAGE_SIZE from a constants module marked 'use client' as critical (it breaks at runtime), and says to remove 'use client' from the constants module.
