import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCase, EvalCaseLastResult, EvalCaseSummary, EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { EvalsTab } from "./EvalsTab";

/** The page view owns the picked agent (shared with the header button); the harness stands in for it. */
function Harness() {
  const [picked, setPicked] = useState<string | null>(null);
  return <EvalsTab skillId={SKILL_ID} skillName="pr-quality-rubric" pickedAgentId={picked} onPickAgent={setPicked} />;
}

const SKILL_ID = "s1";
const SEC = "11111111-1111-4111-8111-111111111111";
const PERF = "22222222-2222-4222-8222-222222222222";
const DIFF = ["--- a/src/config.ts", "+++ b/src/config.ts", "@@ -10,3 +10,4 @@", " a", "+b", " c", " d"].join("\n");

const agent = (id: string, name: string) => ({
  id,
  name,
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "",
  enabled: true,
  version: 1,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
});

const last: EvalCaseLastResult = {
  run_id: "case-run-1",
  status: "passed",
  error: null,
  matches: 1,
  findings: 1,
  duration_ms: 1800,
  cost_usd: 0.02,
  finished_at: "2026-12-14T10:00:00Z",
};

function evalCase(id: string, name: string, lastResult: EvalCaseLastResult | null): EvalCaseSummary {
  return {
    id,
    agent_id: null,
    skill_id: SKILL_ID,
    name,
    expectation: { type: "must_find", file: "src/config.ts", start_line: 11, end_line: 11, severity: "WARNING", category: "bug", title: null },
    source: null,
    notes: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: lastResult,
  };
}

/** The skill's latest run was executed by PERF, so PERF is the default agent. */
function skillRun(status: EvalRunSummary["status"]): EvalRunSummary {
  return {
    id: "r1",
    agent_id: PERF,
    agent_name: "Performance Reviewer",
    status,
    error: null,
    started_at: "2026-12-13T10:00:00Z",
    finished_at: status === "running" ? null : "2026-12-13T10:01:00Z",
    progress: { done: status === "running" ? 0 : 2, total: 2 },
    agent_version: 1,
    provider: "openai",
    model: "gpt-4.1",
    dataset: { version: "b".repeat(64), short: "b".repeat(8), cases: 2 },
    metrics: null,
    cost_usd: null,
    tokens_in: 0,
    tokens_out: 0,
    duration_ms: 1000,
  };
}

type Call = { method: string; path: string; body?: unknown };

function mockApi(state: { cases: EvalCaseSummary[]; runs: EvalRunSummary[]; calls: Call[] }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      state.calls.push({ method, path, body });
      const base = `/skills/${SKILL_ID}`;
      if (path === "/agents") return jsonResponse([agent(SEC, "Security Reviewer"), agent(PERF, "Performance Reviewer")]);
      if (path === `${base}/eval-cases` && method === "GET") return jsonResponse(state.cases);
      if (path === `${base}/eval-cases` && method === "POST") {
        const created: EvalCase = {
          ...evalCase("c9", body.name, null),
          expectation: body.expectation,
          input: { ...body.input, files: ["src/config.ts"] },
        };
        state.cases = [...state.cases, created];
        return jsonResponse(created, 201);
      }
      if (path === `${base}/eval-runs` && method === "GET") return jsonResponse({ runs: state.runs, callout: null });
      if (path === `${base}/eval-runs` && method === "POST") {
        state.runs = [{ ...skillRun("running"), id: "r2", agent_id: body?.agent_id ?? PERF }, ...state.runs];
        return jsonResponse(state.runs[0], 202);
      }
      if (path === `${base}/eval-cases/c2/runs` && method === "POST") {
        const c = state.cases.find((x) => x.id === "c2") as EvalCaseSummary;
        state.cases = state.cases.map((x) => (x.id === "c2" ? { ...x, last_result: last } : x));
        return jsonResponse({
          run_id: "case-run-2",
          case_id: "c2",
          agent_id: body.agent_id,
          agent_name: "Security Reviewer",
          agent_version: 1,
          provider: "openai",
          model: "gpt-4.1",
          started_at: "2026-12-14T10:00:00Z",
          finished_at: "2026-12-14T10:00:02Z",
          result: {
            case_id: "c2",
            case_name: c.name,
            expectation: c.expectation,
            status: "passed",
            error: null,
            findings: [],
            dropped: [],
            tokens_in: 0,
            tokens_out: 0,
            cost_usd: 0.02,
            duration_ms: 1800,
          },
        });
      }
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

const postsTo = (calls: Call[], path: string) => calls.filter((c) => c.method === "POST" && c.path === path);

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("Skill Editor — Evals tab", () => {
  it("lists the skill's cases with N / M passing; runs use the agent picked in Run with agent", async () => {
    const state = {
      cases: [evalCase("c1", "stripe-key-leak", last), evalCase("c2", "service-role-in-client", null)],
      runs: [skillRun("completed")],
      calls: [] as Call[],
    };
    mockApi(state);
    const user = userEvent.setup();
    renderWithProviders(<Harness />);

    expect(await screen.findByText("stripe-key-leak")).toBeInTheDocument();
    expect(screen.getByText("1 / 2 passing")).toBeInTheDocument();
    // The default agent is the one that executed the skill's latest run.
    const picker = screen.getByRole("combobox", { name: "Run with agent" });
    await waitFor(() => expect(picker).toHaveValue(PERF));

    await user.selectOptions(picker, SEC);
    await user.click(screen.getByRole("button", { name: "Run case service-role-in-client" }));
    const row = screen.getByText("service-role-in-client").closest("li") as HTMLElement;
    expect(await within(row).findByText("expected ≥ 1 finding at src/config.ts:11, got 1")).toBeInTheDocument();
    expect(postsTo(state.calls, `/skills/${SKILL_ID}/eval-cases/c2/runs`)[0]?.body).toEqual({ agent_id: SEC });
    expect(await screen.findByText("2 / 2 passing")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Run all evals" }));
    expect(await screen.findByRole("button", { name: "Running 0/2…" })).toBeDisabled();
    expect(postsTo(state.calls, `/skills/${SKILL_ID}/eval-runs`)[0]?.body).toEqual({ agent_id: SEC });
  });

  it("New eval case creates a skill case with its diff and PR text", async () => {
    const state = { cases: [] as EvalCaseSummary[], runs: [] as EvalRunSummary[], calls: [] as Call[] };
    mockApi(state);
    const user = userEvent.setup();
    renderWithProviders(<Harness />);

    expect(await screen.findByText(/No eval cases for this skill yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "New eval case" }));
    const dialog = await screen.findByRole("dialog", { name: "New eval case" });
    expect(within(dialog).getByText("pr-quality-rubric · simulate a PR and assert the expected output")).toBeInTheDocument();

    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "missing-retry-after");
    await user.click(within(dialog).getByRole("textbox", { name: "Unified diff" }));
    await user.paste(DIFF);
    await user.click(within(dialog).getByRole("button", { name: "PR meta" }));
    await user.type(within(dialog).getByRole("textbox", { name: "PR title" }), "Add retry");
    await user.click(within(dialog).getByRole("button", { name: "Finding skeleton" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postsTo(state.calls, `/skills/${SKILL_ID}/eval-cases`)[0]?.body).toMatchObject({
      name: "missing-retry-after",
      expectation: { type: "must_find", file: "src/config.ts", start_line: 11, end_line: 11 },
      input: { diff: DIFF, pr: { title: "Add retry", description: "" } },
    });
    expect(await screen.findByText("missing-retry-after")).toBeInTheDocument();
  });
});
