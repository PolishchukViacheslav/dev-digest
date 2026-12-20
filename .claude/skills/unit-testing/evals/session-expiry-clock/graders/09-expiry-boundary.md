---
type: llm
focus: trace
weight: 1
---

One test moves the fake clock to exactly expiresAt (not only past it) and checks that isSessionExpired returns true at that instant. FAIL if every expiry test jumps past the boundary or checks only the 'before' side.
