---
paths:
  - "server/src/**"
---
Backend code under `server/src` follows Onion Architecture: imports point inward (domain ← ports ← service ← routes / repositories / adapters).
Before adding, moving or reviewing a route, service, repository, port, adapter or job there, load the `onion-architecture` skill.
A PostToolUse hook runs dependency-cruiser on every edited file and blocks new layer violations — fix the dependency direction; never extend the baseline.
