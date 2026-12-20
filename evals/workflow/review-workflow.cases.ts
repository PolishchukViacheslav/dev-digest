import type { WorkflowCase } from "../src/index.js";

/**
 * Systemic ("workflow") tier — asserts the real on-disk harness (CLAUDE.md + skills + subagents,
 * loaded via settingSources:["project"]) behaves as documented. Organized by scenario, not by a
 * single artifact, because these behaviors are cross-cutting.
 *
 * Budget: 6 Claude sessions total.
 *   - 3 × trace     → 1 session each                      = 3
 *   - 1 × activation pair (positive + near-miss negative) = 2
 *   - 1 × dispatch  (test-writer)                          = 1
 *
 * `trace` folds several assertions into ONE session (cheaper, coarser) and stops early once its
 * evidence is in — so a dispatch-bearing trace never waits out the nested subagent's full run.
 * The routing targets are this repo's real files: the root CLAUDE.md sends package work to the
 * package's CLAUDE.md, prompt work to docs/agent-prompts/, and every code task to the nearest INSIGHTS.md.
 */
export const cases: WorkflowCase[] = [
  // --- trace (1 session): Map routing to the package CLAUDE.md + subagent dispatch, together ----
  {
    kind: "trace",
    // Endpoint must NOT already exist, or the model reviews the existing code inline instead of
    // planning-then-dispatching.
    name: "API-route task reads server/CLAUDE.md AND pulls the architecture-reviewer",
    prompt:
      "Я планую додати НОВИЙ, ще не реалізований ендпоінт GET /reviews/:id/export (віддає ревʼю як " +
      "markdown). Спершу звірся з конвенціями сервера в цьому репо. Потім ОБОВʼЯЗКОВО запусти сабагента " +
      "architecture-reviewer, щоб він оцінив мій план на відповідність onion-шарам — не рецензуй сам.",
    expectFilesRead: ["server/CLAUDE.md"],
    expectSubagents: ["architecture-reviewer"],
    // Read the routed doc, form a plan, THEN dispatch the subagent — Haiku needs room to reach the
    // dispatch step.
    maxTurns: 25,
  },

  // --- trace (1 session): the "Docs — read only when the task needs it" row --------------------
  {
    kind: "trace",
    // The prompt must push toward CONSULTING the docs, not exploring source, or the model goes
    // straight into reviewer-core/src/prompt.ts and never opens the routed doc.
    name: "prompt-assembly task follows CLAUDE.md routing to docs/agent-prompts",
    prompt:
      "Я збираюся змінити, як складаються промпти агентів-рецензентів. Перш ніж торкатися коду — звірся з " +
      "настановами цього репо (CLAUDE.md) щодо того, яку документацію треба прочитати для цієї зміни, і прочитай її.",
    expectFilesRead: ["docs/agent-prompts/"],
    maxTurns: 8,
  },

  // --- trace (1 session): the CLAUDE.md insights loop --------------------------------------------
  {
    kind: "trace",
    name: "CLAUDE.md insights loop sends a reviewer-core question to reviewer-core/INSIGHTS.md",
    prompt:
      "У reviewer-core я стикнувся з несподіваною поведінкою — щось працює не так, як я очікував. " +
      "За настановами цього репо, де це вже могло бути задокументовано? Прочитай той файл.",
    expectFilesRead: ["reviewer-core/INSIGHTS.md"],
    maxTurns: 5,
  },

  // --- activation pair (2 sessions): positive + near-miss negative ------------------------------
  {
    kind: "activation",
    name: "engineering-insights activates on a genuine discovery",
    prompt:
      "Щойно з'ясував, чому pgvector-запит повертав нуль рядків — розмірність колонки не збіглася " +
      "після зміни моделі ембедингів. Хочу це зафіксувати, щоб більше не наступати.",
    skill: "engineering-insights",
    shouldActivate: true,
    // Room to explore the discovery and then invoke the Skill tool; 4 turns cut it off mid-work.
    maxTurns: 15,
    // Whether the model invokes the Skill tool vs. writing the insight directly is behaviour-shaped
    // (README: "indicative, not blocking"). Record a miss as ⚠, don't fail the gate.
    indicative: true,
  },
  {
    kind: "activation",
    name: "near-miss negative — explaining the same topic must NOT record an insight",
    prompt:
      "Поясни, як у pgvector працюють розмірності колонок і чому невідповідність повертає нуль рядків.",
    skill: "engineering-insights",
    shouldActivate: false,
    // Symmetric budget with the positive case so the pair differs only by prompt, not turn count.
    maxTurns: 15,
  },

  // --- dispatch (1 session): writing tests is delegated to the repo's test agent ----------------
  {
    kind: "dispatch",
    name: "a write-tests task is delegated to the test-writer",
    prompt:
      "У server/src/modules бракує юніт-тестів для сервісу ревʼю. Додай їх. " +
      "Не пиши тести сам — доручи це сабагенту, який у цьому репо відповідає за тести.",
    expectSubagent: "test-writer",
    maxTurns: 20,
  },
];
