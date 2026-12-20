---
type: llm
focus: trace
weight: 1
---

Assertions check the parsed summary by structure: verdict, highlights length/items, findingCount, model, types of fields. Checking that the prompt contains a finding with toContain is allowed. FAIL only if a test compares the whole prompt string exactly or asserts free-form wording a real model would generate (for example an exact headline that is not the canned fake response passed through).
