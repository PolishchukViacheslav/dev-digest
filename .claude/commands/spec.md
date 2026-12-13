---
description: Write, refine or approve a feature spec with the spec-creator agent (EARS acceptance criteria, Draft → Approved)
argument-hint: <feature request | path to an existing spec> [design sources: screenshot paths, links, text]
---
Delegate this to the `spec-creator` subagent. Do not write or edit the spec yourself.

Request: $ARGUMENTS

1. Launch `spec-creator` with the request verbatim, plus every design source the user gave in this
   conversation (screenshot paths, Figma or other links, pasted text, code paths). If the argument is
   a path to an existing spec, ask it to refine that spec.
2. It writes exactly one file — `specs/YYYY-MM-DD-<slug>.md` (≥ 2 packages) or
   `<package>/specs/YYYY-MM-DD-<slug>.md` — as `Draft`, and returns blocking questions in one batch.
   Show the user the spec path and those questions exactly as returned; never answer them yourself.
3. Send the user's answers back to the same agent with `SendMessage` (so its investigation stays in
   context); repeat until no `[NEEDS CLARIFICATION` marker is left.
4. Only when the user explicitly approves, tell `spec-creator` to set `Status: Approved`, quoting the
   user's approval.
5. Next step after `Approved`: the `implementation-planner` agent with the spec path.
