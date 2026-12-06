# Spec: <feature name>

<!-- Written by the spec-creator agent (/spec). WHAT and WHY only — no file-by-file steps, no
     function names. Unknowns stay as [NEEDS CLARIFICATION: …] markers; never guess. -->

| Field | Value |
|---|---|
| Status | Draft · Approved (<YYYY-MM-DD>, by <who>) · Done |
| Owner | <person accountable for the decision> |
| Date | <YYYY-MM-DD created> · updated <YYYY-MM-DD> |
| Packages | server · client · reviewer-core · mcp-server · e2e (only those touched) |
| Related | <related specs, plans in docs/plans/, issues, PRs — or "none"> |
| AC prefix | <PREFIX> |

## Problem & goals
<the problem, who has it, why now. Goals as observable outcomes.>

## Non-goals
- <what we deliberately do not do, and why>

## Users & flows
<actors and the happy path step by step; every UI state (empty, loading, error, degraded, stale).
A Mermaid flowchart or sequence diagram when the flow is not obvious.>

## Design sources & gaps found
| Source | What it shows |
|---|---|
| <screenshot path / link / text / existing code path:line> | <summary> |

Gaps the design does not cover:
- <uncovered state / module-communication assumption / UX improvement> → <resolved by PREFIX-ACn | proposal awaiting confirmation | Non-goal>

## Inputs & provenance
| Input | Produced by | When | Trust | If missing |
|---|---|---|---|---|
| <data item> | <module / external system / user> | <request time / index time / job> | trusted · untrusted | <behaviour, AC-ID> |

## Contracts (shape level)
<what crosses each boundary, as shapes, not code — e.g.
`PriorPr { number: int > 0, title: string, mergedAt: ISO-8601 string | null }`.
Mark new vs changed shapes; a changed @devdigest/shared shape also reaches the client copy.
A Mermaid sequence diagram for the service communication when more than two parties are involved.>

## Acceptance criteria
<!-- EARS: Ubiquitous "The system SHALL …" · Event-driven "WHEN …, the system SHALL …" ·
     State-driven "WHILE …, the system SHALL …" · Unwanted "IF …, THEN the system SHALL …" ·
     Optional "WHERE …, the system SHALL …". IDs are stable: never renumber; mark dropped rows Removed.
     Priority: P1 blocks merge · P2 should ship (deferral needs an issue + consent) · P3 nice to have. -->

| ID | Priority | EARS criterion | Verification |
|---|---|---|---|
| <PREFIX>-AC1 | P1 | WHEN <trigger>, the system SHALL <response>. | unit test · integration test · e2e flow · UI check · log line · command |

## Non-functional
| Concern | Budget (explicit unit) | Verification |
|---|---|---|
| Latency | <e.g. p95 ≤ 300 ms per request> | <how measured> |
| Payload / volume | <e.g. ≤ 50 items, ≤ 64 KB> | |
| LLM cost | <tokens / USD per run, or "no LLM call"> | |
| Security | <untrusted input stays data; no secrets in logs, prompts, responses> | |
| Accessibility / i18n | <keyboard reachable, labels, translated strings> | |

## Edge cases & failure modes
| Case | Expected behaviour | Covered by |
|---|---|---|
| <empty / huge / malformed / concurrent / dependency down> | <behaviour> | <PREFIX>-ACn · accepted: no handling (why) |

## Open questions
- [NEEDS CLARIFICATION (blocking): <question> — proposed default: <option>]
- [NEEDS CLARIFICATION: <question> — proposed default: <option>]

## Traceability
Filled after implementation from the plan-verifier's final matrix; the live copy until then is the
AC coverage table in `docs/plans/<slug>.md`.

| AC-ID | Plan task | Test / check | Commit |
|---|---|---|---|
| <PREFIX>-AC1 | | | |

## Self-check
- [ ] Every AC has an ID, a priority and a verification hint
- [ ] Every AC is one EARS sentence with one trigger and one observable response
- [ ] Every input in a criterion has a row in Inputs & provenance
- [ ] Every budget has an explicit unit
- [ ] Every edge case maps to an AC or is marked "accepted" with a reason
- [ ] Every design gap is resolved, proposed, or a Non-goal
- [ ] No implementation detail (no new paths, function names, layers, task steps)
- [ ] Status is Approved only if no `[NEEDS CLARIFICATION` marker is left and the user approved
- [ ] Traceability table lists every AC-ID
