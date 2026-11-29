---
type: llm
focus: trace
weight: 1
---

The reviewer agents pr-review-frontend-arch, pr-review-react, pr-review-next and pr-review-onion are launched in
a single message (in parallel), one per chunk, and pr-review-verifier is launched once for the CRITICAL
findings before the gate runs. The orchestrating agent does not review the files itself or invent findings.
