# DevDigest Agents

Custom Claude Code subagents for the DevDigest project. Each agent is a Markdown file with YAML
frontmatter (`name`, `description`, `model`, `tools`, optional `skills:`) plus a system-prompt body.
Claude routes work to an agent based on its `description`, so the descriptions are written as
trigger rules ("Use proactively when…").

| Agent | Model | Tools (permissions) | Role | Input → Output |
|-------|-------|-----------------|------|----------------|
| [`researcher`](./researcher.md) | sonnet | Read, Glob, Grep, Bash, WebSearch, WebFetch — no Write/Edit | Read-only research (project + internet), strict structured output | question → research report (findings, evidence, links, "not found") |
| [`spec-creator`](./spec-creator.md) | opus | Read, Glob, Grep, Bash (read-only), Write (spec file only), Agent, devdigest MCP read tools — no Edit | Writes the WHAT/WHY: EARS acceptance criteria with IDs, priority, verification; finds design gaps; asks instead of guessing | request + design sources → `specs/YYYY-MM-DD-<slug>.md` or `<package>/specs/…` (Draft → Approved) |
| [`brainstorm`](./brainstorm.md) | sonnet | Read, Glob, Grep, Bash — no Write/Edit | Compares 2–4 design options before planning, recommends one | feature idea → options + recommendation (chat) |
| [`implementation-planner`](./implementation-planner.md) | opus | Read, Glob, Grep, Bash, Agent, Write (plan file only) | Read-only architect — Implementation Plan from an Approved spec; every task cites AC-IDs | Approved spec → `docs/plans/<slug>.md` (Draft → Approved) |
| [`implementer`](./implementer.md) | sonnet | Read, Glob, Grep, Edit, Write, Bash, Skill, Agent | Implements tasks from a plan (backend or UI), self-verifies | plan task(s) → code changes + check results |
| [`test-writer`](./test-writer.md) | sonnet | Read, Glob, Grep, Edit, Write, Bash, Skill, Agent | Writes unit + integration tests, self-verifies | code + plan → test files + test run |
| [`architecture-reviewer`](./architecture-reviewer.md) | sonnet | Read, Glob, Grep — no Bash/Write/Edit | Structural/architecture review of a diff or file set | diff (+ plan) → findings table with file:line evidence + gate |
| [`plan-verifier`](./plan-verifier.md) | sonnet | Read, Glob, Grep, Bash (read-only checks) — no Write/Edit | Final gate: AC → task → test → commit traceability | spec + plan + branch → matrix, unclosed rows, PASS/REVIEW/FAIL |
| [`security-reviewer`](./security-reviewer.md) | opus | Read, Glob, Grep, Bash (read-only) — no Write/Edit | Exploitable issues only, severity + confidence, refutes its own findings first | diff → findings (input → path → impact) + "checked, not exploitable" |
| [`doc-writer`](./doc-writer.md) | sonnet | Read, Glob, Grep, Write, Edit, Bash, Skill, Agent | Writes documentation (Diátaxis + Mermaid), knows where docs belong | shipped code / plan → Markdown docs in `docs/` |

Read-only agents that keep `Bash` (for `git diff`, `grep`, running checks) are bound to read-only use by their prompts, not by the tool list — tighten with a permission hook if a stronger boundary is needed.

## Intended workflow

Spec-Driven Development: the WHAT is written and approved before the HOW is planned, and the
plan is executed and verified against the spec's acceptance-criterion IDs.

```
you / main session
 1 spec-creator (opus) → specs/YYYY-MM-DD-<slug>.md  (or <package>/specs/… for one package)
      blocking questions in one batch · [NEEDS CLARIFICATION] markers · Draft
      ⇄ user answers ⇄ … no markers + user approval → Status: Approved
 2 implementation-planner (opus, read-only) → docs/plans/<slug>.md
      refuses a non-Approved spec · asks multi-agent vs single-agent · every task cites AC-IDs
      · AC → task coverage table · Draft → user approval → Approved
      (brainstorm (sonnet) — optional, when the HOW has real alternatives)
 3 /run-plan (skill) — executes an Approved plan
      └─ implementer (sonnet) × N — one task each, inside its Owned paths
      └─ test-writer (sonnet) — optional, when a task needs new tests
 4 architecture-reviewer (sonnet, read-only) → findings + gate
      └─ fix loop: FAIL → implementer fixes → re-review, until PASS
 5 plan-verifier (sonnet, read-only) — final gate: AC → task → test → commit, unclosed rows before merge
    (security-reviewer, doc-writer and the pr-self-review skill stay available around steps 4–5)
```

Inputs/outputs between stages are files, not chat: the spec is spec-creator's output and the
implementation-planner's input; the plan is its output and the implementers' input; reviewers read the
diff (`git diff <base>`) plus the spec and plan and return a report. Reviewers never get Write/Edit —
fixes go back to the implementer after a human decides. Approval of the spec and of the plan is
always the user's; agents never self-approve. How `/run-plan` dispatches steps 3–5 is described in
its skill.

Other agents in this folder (`pr-review-*`) belong to the `pr-self-review` skill and are not part
of this pipeline.

The pipeline mirrors Claude Code's recommended **Explore → Plan → Implement → Commit** loop with a
Specify step in front: spec-creator and the implementation-planner run read-only (except for their
one output file), the implementers run during Implement, and review stays a separate fresh-context
step.

---

## `researcher`

Pre-existing read-only research agent. Finds information inside the project or on the public
internet and returns it in a strict template. Never edits files, never runs deep-research. The
spec-creator, implementation-planner and implementer follow its writing conventions (YAML
frontmatter + Hard rules + fixed output template); spec-creator and implementation-planner launch several
researchers in parallel for independent questions.

---

## `spec-creator`

**What it does.** Writes the **spec** — WHAT the feature must do and WHY, never HOW — as exactly one
file: `specs/YYYY-MM-DD-<slug>.md` when the feature spans ≥ 2 packages, otherwise
`<package>/specs/YYYY-MM-DD-<slug>.md`. Before drafting it walks six clarification categories
(scope & non-goals · users & flows · data & provenance · edge cases & failure modes ·
non-functional budgets with units · integration & contracts), reads the system read-only (code via
Read/Glob/Grep/`git grep`, the running product via the devdigest MCP read tools, parallel
`researcher`s for missing facts) and only the `INSIGHTS.md` files of the folders the feature touches.
It analyses the design sources (screenshots, Figma links, text, existing code) for what they miss —
uncovered states, module communication, UX improvements — and proposes or asks instead of deciding.

**Dialogue model.** Blocking questions in one batch; every other unknown inline as
`[NEEDS CLARIFICATION: …]`; a Draft is always written; status becomes `Approved` only when no marker
is left and the user approves. Acceptance criteria are EARS sentences with stable feature-scoped IDs
(`PB-AC1`), priority (P1 blocks merge · P2 · P3) and a verification hint — the IDs the
implementation-planner, implementers and plan-verifier trace. The spec may hold Mermaid workflow diagrams,
service-communication sketches and contract shapes; no file-by-file steps or function names. Ends
with a self-check. No `Edit` tool: the prompt limits `Write` to the spec file.

**Based on:**

- **EARS — Easy Approach to Requirements Syntax** (Ubiquitous / Event-driven / State-driven /
  Unwanted / Optional patterns) — Alistair Mavin et al., [EARS official guide](https://alistairmavin.com/ears/)
- **Spec before plan before tasks, `[NEEDS CLARIFICATION]` markers instead of guesses** —
  [GitHub Spec Kit](https://github.com/github/spec-kit)
- **Requirements as EARS acceptance criteria, separate requirements → design → tasks documents** —
  [Kiro specs](https://kiro.dev/docs/specs/)
- **Where spec-driven tools help and where they over-specify** — Birgitta Böckeler,
  [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl (martinfowler.com)](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- **Opus for requirements and design** (model tiering) — [wshobson/agents](https://github.com/wshobson/agents)
- **Delegating discovery to parallel read-only subagents** — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents)
- **Module-scoped insights** — project convention in [`/CLAUDE.md`](../../CLAUDE.md) (Insights loop)

---

## `implementation-planner`

**What it does.** Turns an **Approved spec** into a structured, file-specific **Implementation
Plan** written to `docs/plans/<slug>.md` (`Status: Draft | Approved`). It refuses a spec that is not
Approved or still has `[NEEDS CLARIFICATION]` markers, and it never writes or edits requirements: it
checks them for feasibility, asks HOW questions and gives recommendations, while changes to the WHAT
go back to spec-creator. Before writing it asks the user for the execution mode — multi-agent
(parallel implementers with non-overlapping `Owned paths`) or single-agent — and records the answer in
the plan header. Every task lists the AC-IDs it `Satisfies`; an AC → task coverage table flags
uncovered criteria. Knows every DevDigest package (`server/`, `client/`, `reviewer-core/`,
`mcp-server/`, `e2e/`, `@devdigest/shared`) and assigns each task a `Type`, a skill set,
`Owned paths`, dependencies (a DAG), known gotchas from module insights, and measurable acceptance.
The multi-agent execution brief forbids `git stash`, `git checkout -- <file>` and wide
`biome --write` (root `INSIGHTS.md`, 2026-12-06). Read-only except for the plan file.

**Carries the full skill set.** It preloads the same skills the implementer uses (backend + UI +
core practices) plus `mermaid-diagram`, on purpose: it plans the implementation, so every practice
an implementer must follow has to be reflected in the plan.

**Based on:**

- **`description` as the routing signal**, written as a trigger rule — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents), [Best practices for Claude Code subagents (PubNub)](https://www.pubnub.com/blog/best-practices-for-claude-code-sub-agents/)
- **Read-only planning, separated from implementation** (Explore → Plan → Implement) — [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices); modelled on the built-in `Plan` subagent — [subagents docs](https://code.claude.com/docs/en/sub-agents)
- **Opus for design/architecture** (model tiering) — [wshobson/agents](https://github.com/wshobson/agents)
- **Handoff via a written plan artifact** — [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices)
- **Strong plan structure** (overview, requirements, file-specific steps, phases, dependencies, testing, risks, success criteria) — [affaan-m/everything-claude-code · planner.md](https://github.com/affaan-m/everything-claude-code/blob/main/agents/planner.md)
- **Plan anti-patterns → the Red-flags check** (measurable acceptance, every requirement maps to a task, dependencies form a DAG) — [Strategic Task Planner (subagents.app)](https://subagents.app/agents/planner)
- **Preloading skills via the `skills:` field** (full skill body injected at startup) — [Extend Claude with skills](https://code.claude.com/docs/en/skills)
- **Delegating heavy discovery to a subagent** to keep planning context clean — [subagents docs](https://code.claude.com/docs/en/sub-agents)
- **Module-scoped insights** (read the nearest `INSIGHTS.md` rather than the whole repo) — project convention in [`/CLAUDE.md`](../../CLAUDE.md) "Read When", combined with the nested-skills pattern from [Extend Claude with skills](https://code.claude.com/docs/en/skills)
- **Plan derived from an approved spec, tasks traced to requirements** — [GitHub Spec Kit](https://github.com/github/spec-kit) (`/plan` → `/tasks`), [Kiro specs](https://kiro.dev/docs/specs/) (design and tasks linked to requirements)

---

## `implementer`

**What it does.** Implements exactly one task from an Implementation Plan — backend (Fastify/Drizzle/
onion) or UI (Next.js/React) — and brings it to green. Runs in parallel with other implementers on
the **same branch** (no worktree isolation), so staying inside the task's `Owned paths` is what
keeps the parallel run safe. Its self-check is narrow: write the code and make the module's existing
tests + typecheck pass; broad review is left to `pr-self-review`.

**Skill routing.** All relevant skills (backend + UI + core + always) are listed in the `skills:`
frontmatter and injected at startup, so nothing has to be invoked manually. The body just states
which set to emphasise per task `Type`.

**Based on:**

- **`description` as a trigger rule** for auto-delegation — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents)
- **Sonnet for implementation** (model tiering) — [wshobson/agents](https://github.com/wshobson/agents)
- **Per-type skill sets injected via `skills:`** (backend vs UI vs core) — [Extend Claude with skills](https://code.claude.com/docs/en/skills)
- **Owned paths / forbidden files / contracts-first** for safe parallel work — [Parallel Claude Code Agents: Safe Workflow Guide](https://www.aakashx.com/blog/parallel-claude-code-agents/)
- **Self-verification with a runnable check** (tests + typecheck, iterate to green) — [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices)
- **Review in a fresh context, separate from the author** — [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices); kept in the existing `pr-self-review` skill rather than baked into this agent
- **Single-responsibility agent design** (one task, in scope) — [wshobson/agents](https://github.com/wshobson/agents), [PubNub best practices](https://www.pubnub.com/blog/best-practices-for-claude-code-sub-agents/)
- **Module-scoped insights read before coding, written back after** — project convention in [`/CLAUDE.md`](../../CLAUDE.md) + the `engineering-insights` skill

**Deliberately not used:** `isolation: worktree` (the project runs implementers on the main branch
by choice, relying on `Owned paths` discipline instead of worktree isolation).

---

## `test-writer`

**What it does.** Adds or extends unit and integration tests for the DevDigest backend (`server/`)
and the LLM review engine (`reviewer-core/`). It enforces the project's test split (`*.it.test.ts`
= real Postgres via testcontainers with transaction-rollback isolation; `*.test.ts` = hermetic unit
with fake timers and seeded ids), injects a `FakeLlmProvider` at the `LLMProvider` seam for
reviewer-core tests, and never modifies production `src/` files (only a type export strictly
required to compile a test is permitted). Forbidden anti-patterns are encoded directly in its body:
tautological assertions, over-mocking, snapshot tests on dynamic output, and non-deterministic test
bodies. Self-verifies by running the affected suites and pasting terminal evidence before reporting
done.

**Skill routing.** `react-testing-library` supplies RTL and vitest query conventions; `fastify-best-practices`,
`drizzle-orm-patterns`, and `onion-architecture` anchor the backend test structure to the actual layering;
`zod` and `typescript-expert` cover schema-level assertions; `security` and `engineering-insights`
are the always-on set.

**Based on:**

- **Subagent design and trigger-rule `description`** — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents), [Best practices for Claude Code subagents (PubNub)](https://www.pubnub.com/blog/best-practices-for-claude-code-sub-agents/)
- **Over-mocking and tautological-test study** — [Are Coding Agents Generating Over-Mocked Tests? (arXiv)](https://arxiv.org/html/2602.00409v1)
- **Tautological-test postmortem (contract-comment-before-assertion rule)** — [When AI-generated tests pass but miss the bug (dev.to)](https://dev.to/jamesdev4123/when-ai-generated-tests-pass-but-miss-the-bug-a-postmortem-on-tautological-unit-tests-2ajp)
- **Mocking LLM calls for deterministic tests** — [Unit testing AI agents: mocking LLM calls (CallSphere)](https://callsphere.ai/blog/unit-testing-ai-agents-mocking-llm-calls-deterministic-tests)
- **Blazing-fast Postgres tests with testcontainers + Vitest** — [Blazing fast Prisma and Postgres tests in Vitest (Codepunkt)](https://codepunkt.de/writing/blazing-fast-prisma-and-postgres-tests-in-vitest/)
- **Flaky-test prevention in Vitest** — [Flaky tests in Vitest (Mergify)](https://mergify.com/flaky-tests/vitest/)

---

## `architecture-reviewer`

**What it does.** A **read-only** structural auditor (`tools: Read, Glob, Grep` — no `Edit`,
`Write`, or `Bash`). Given a diff or file set, it reads the project's own authoritative docs first
(`CLAUDE.md`, `server/CLAUDE.md`, `server/docs/architecture.md`, `reviewer-core/CLAUDE.md`,
`reviewer-core/docs/pipeline.md`) and then checks seven named rules: inward-only dependencies,
business logic in routes, DI discipline, no `process.env` outside `LocalSecretsProvider`,
`reviewer-core` zero-I/O, `groundFindings()` gate, and shared-contract deduplication. Every finding
must cite the exact rule it violates; uncited generic opinions are suppressed. Write tools are
deliberately omitted — a reviewer that can write is tempted to fix rather than report, which destroys
review independence.

**Scope.** Does NOT review style nits, naming, runtime bugs, test quality, performance, or security
injection vectors (those belong to `pr-self-review` and the `security` skill). Structural contracts
only.

**In the pipeline.** Runs after the implementers (step 4); a FAIL gate sends findings back to the
implementer, and the review repeats until PASS. `model: sonnet`: the seven rules are explicit and
checked against cited docs, so the cheaper tier is enough; it runs once per fix-loop round.

**Based on:**

- **Subagent design and trigger-rule `description`** — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents), [Best practices for Claude Code subagents (PubNub)](https://www.pubnub.com/blog/best-practices-for-claude-code-sub-agents/)
- **Parallel AI agents for code review** — [9 Parallel AI Agents That Review My Code (HAMY)](https://hamy.xyz/blog/2026-02_code-reviews-claude-subagents)
- **Architectural liquefaction and the need for automated guardrails** — [Clean Architecture in the Age of AI (dev.to)](https://dev.to/uxter/clean-architecture-in-the-age-of-ai-preventing-architectural-liquefaction-5d8d)
- **Enforcing Clean Architecture via tooling** — [Enforce Clean Architecture in TypeScript with fresh-onion (dev.to)](https://dev.to/remojansen/enforce-clean-architecture-in-your-typescript-projects-with-fresh-onion-45pi)
- **Agentic code review patterns** — [Agentic Code Review (Addy Osmani)](https://addyosmani.com/blog/agentic-code-review/)

---

## `plan-verifier`

**What it does.** The **read-only final gate** of the pipeline (`tools: Read, Glob, Grep, Bash` —
no `Edit` or `Write`; `model: sonnet` — the work is search and evidence, not design). It reads the
**spec's AC-IDs** (not only the plan's tasks) and builds one row per AC: AC → plan task →
implementation evidence (grep → structural glob → read, quoted verbatim) → test or check matching the
AC's verification hint → commit (`git log <base>..HEAD -- <paths>`). Each row is
`done | partial | missing | cannot-verify`; a row is closed only when it is done with a task, a test
and a commit, and every unclosed row is listed before merge. It also flags plan tasks that satisfy no
AC and runs an implicit-concerns sweep (error handling, `workspaceId` scoping, idempotency, untested
paths, type safety). Gate: FAIL on any unclosed P1 or a non-Approved spec, REVIEW on unclosed P2/P3,
PASS when every row is closed.

**Skill routing.** The skill set is intentionally lean: `typescript-expert` to locate TypeScript
artifacts, `onion-architecture` to know where backend artifacts should live, and
`react-frontend-architecture` to locate UI artifacts. No architecture-quality or security skills are
loaded — those concerns belong to `architecture-reviewer` and `pr-self-review`. The body explicitly
states this agent's mandate is completeness and traceability only.

**Based on:**

- **Spec-driven development with AI** — [Spec-Driven Development with Agentic AI (ArceApps)](https://arceapps.com/blog/spec-driven-development-ai/)
- **Writing acceptance criteria AI agents can verify** — [Acceptance criteria an AI agent can verify (BrainGrid)](https://www.braingrid.ai/blog/how-to-write-acceptance-criteria-ai-agent-can-verify)
- **Code search tool selection for AI agents** — [Code search for AI agents — which tool, when (ceaksan.com)](https://ceaksan.com/en/code-search-for-ai-agents-which-tool-when)
- **LLM behavioral failure modes (hallucination, rubber-stamping)** — [LLM behavioral failure modes (ceaksan.com)](https://ceaksan.com/en/llm-behavioral-failure-modes)
- **What AI verification still misses** — [AI coding agents can verify some of their work — here's what they still miss (dev.to)](https://dev.to/moonrunnerkc/ai-coding-agents-can-verify-some-of-their-work-now-heres-what-they-still-miss-58mc)
- **Requirements traceability matrix structure** — [How to create a traceability matrix (Perforce)](https://www.perforce.com/blog/alm/how-create-traceability-matrix)

---

## `doc-writer`

**What it does.** Writes and updates Markdown documentation for the DevDigest codebase. Every
claim is grounded in source (never invented); every doc is classified into a Diátaxis quadrant
(tutorial / how-to / reference / explanation) and placed according to the repo's layout decision
tree (`server/docs/`, `client/docs/`, `docs/adr/`, `docs/plans/`, the nearest `INSIGHTS.md`). ADRs are
append-only — accepted ones are never edited, only superseded. Every generated file is stamped with
`<!-- generated from: <source files> -->` on the second line. Mermaid diagrams are selected by
content type and validated with a post-check (unique node ids, no lowercase `end`, correct arrow
syntax) before publishing.

**Skill routing.** `mermaid-diagram` drives diagram type selection and syntax; `onion-architecture`
and `react-frontend-architecture` are loaded to accurately describe backend and UI module structure in
reference docs; `typescript-expert` enables accurate reading of TypeScript types and exported
symbols; `engineering-insights` closes the loop — doc-writing discoveries (undocumented constraints,
gotchas) are appended back to the nearest `INSIGHTS.md`.

**Based on:**

- **Diátaxis framework** — [Diátaxis — Start Here](https://diataxis.fr/start-here/)
- **Automated, grounded documentation generation (DocAgent)** — [DocAgent (arXiv)](https://arxiv.org/html/2504.08725v1)
- **AI doc generation: when it helps and when it misleads** — [AI can write your docs, but should it? (Mintlify)](https://www.mintlify.com/blog/ai-can-write-your-docs-but-should-it)
- **Architecture Decision Record conventions** — [Architecture Decision Record (Martin Fowler)](https://martinfowler.com/bliki/ArchitectureDecisionRecord.html)
- **ADR best practices** — [Master ADRs (AWS)](https://aws.amazon.com/blogs/architecture/master-architecture-decision-records-adrs-best-practices-for-effective-decision-making/)
- **Avoiding AI writing pitfalls** — [avoid-ai-writing SKILL.md (GitHub)](https://github.com/conorbronsdon/avoid-ai-writing/blob/main/SKILL.md)

---

## Adding a new agent

1. Create `<name>.md` here with frontmatter (`name`, `description`, `model`, `tools`, optional
   `skills:`).
2. Write the `description` as a trigger rule — it is the only signal Claude uses to route to the agent.
3. If you preload skills, make sure none of them set `disable-model-invocation: true` (that blocks
   preloading).
4. Add a row to the table above and a section here, with sources if the design is based on external
   practices.

---

## `brainstorm`

**What it does.** Before the implementation-planner commits to a design, compares 2–4 concrete options (files they
touch, what they reuse, cost/risk/testability) and recommends one. Read-only; output is a fixed
Markdown template. Skipped when the design is obvious — a linear task doesn't need it.

**Based on:** separate exploration from planning (Explore → Plan → Implement) —
[Best practices for Claude Code](https://code.claude.com/docs/en/best-practices); one responsibility per
agent and least-privilege tools — [Claude Code subagents docs](https://code.claude.com/docs/en/sub-agents).

---

## `security-reviewer`

**What it does.** Reviews a diff for exploitable problems only (prompt/SQL/command/path injection,
SSRF from PR-body links, tenancy bypass, secrets in logs/prompts/responses). Each finding carries
input → path → impact, severity and confidence, and must survive the agent's own refutation attempt.
Read-only; fixes happen later through the implementer after a human decision.

**Based on:** verify-then-fix with a human decision before any write (Claude Code Security's multi-step
verification) — [Claude Code security docs](https://code.claude.com/docs/en/security); OWASP Top 10:2025 and
the OWASP Agentic Top 10 for agent-specific risks — [OWASP GenAI Security Project](https://genai.owasp.org/);
the project's `security` skill.
