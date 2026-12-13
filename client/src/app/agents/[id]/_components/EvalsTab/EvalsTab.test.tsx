import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCaseSummary, EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { EvalsTab } from "./EvalsTab";

const AGENT_ID = "ag1";

function metrics(recall: number, passed: number) {
  return {
    recall,
    precision: 0.5,
    citation_pass_rate: 1,
    passed,
    scored: 3,
    errored: 0,
    must_find_total: 2,
    must_not_flag_total: 1,
    findings_kept: 4,
    invalid_citations: 0,
  };
}

function run(id: string, status: EvalRunSummary["status"], m: ReturnType<typeof metrics> | null, done = 3): EvalRunSummary {
  return {
    id,
    agent_id: AGENT_ID,
    agent_name: "Sec",
    status,
    error: null,
    started_at: "2026-12-10T10:00:00Z",
    finished_at: status === "running" ? null : "2026-12-10T10:01:00Z",
    progress: { done, total: 3 },
    agent_version: 1,
    provider: "openai",
    model: "gpt-4.1",
    dataset: { version: "a".repeat(64), short: "a".repeat(8), cases: 3 },
    metrics: m,
    cost_usd: null,
    tokens_in: 0,
    tokens_out: 0,
    duration_ms: 1000,
  };
}

function evalCase(id: string, name: string, type: "must_find" | "must_not_flag", last: EvalCaseSummary["last_result"]): EvalCaseSummary {
  return {
    id,
    agent_id: AGENT_ID,
    name,
    expectation: { type, file: "src/a.ts", start_line: 10, end_line: 12, severity: "CRITICAL", category: "security", title: null },
    source: null,
    notes: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: last,
  };
}

type Api = { cases: EvalCaseSummary[]; runs: EvalRunSummary[]; calls: { method: string; path: string; body?: unknown }[] };

function mockApi(api: Api) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      api.calls.push({ method, path, body });
      if (path === `/agents/${AGENT_ID}/eval-cases` && method === "GET") return jsonResponse(api.cases);
      if (path === `/agents/${AGENT_ID}/eval-runs` && method === "GET") return jsonResponse({ runs: api.runs, callout: null });
      if (path === `/agents/${AGENT_ID}/eval-runs` && method === "POST") {
        api.runs = [run("r3", "running", null, 1), ...api.runs];
        return jsonResponse(api.runs[0], 201);
      }
      if (method === "PATCH") return jsonResponse({ ...api.cases[0], ...body });
      if (method === "DELETE") {
        api.cases = api.cases.slice(1);
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

const PASSED = { run_id: "r2", status: "passed", matches: 1, findings: 2 } as const;
const FAILED = { run_id: "r2", status: "failed", matches: 0, findings: 1 } as const;

describe("Agent Editor — Evals tab", () => {
  it("lists cases with outcome, tag and match count, N/M passing, tiles with deltas and the dashboard link", async () => {
    mockApi({
      cases: [evalCase("c1", "SQL injection", "must_find", PASSED), evalCase("c2", "No style nits", "must_not_flag", FAILED)],
      runs: [run("r2", "completed", metrics(0.8, 2)), run("r1", "completed", metrics(0.6, 1))],
      calls: [],
    });
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText("SQL injection")).toBeInTheDocument();
    expect(screen.getByText("1/2 passing")).toBeInTheDocument();
    expect(screen.getByText("expects a match at src/a.ts:10-12 · got 1")).toBeInTheDocument();
    expect(screen.getByText("expects no match at src/a.ts:10-12 · got 0")).toBeInTheDocument();
    expect(screen.getAllByText("CRITICAL · security")).toHaveLength(2);
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("▲ 20 pts")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View full dashboard/ })).toHaveAttribute("href", `/eval/agents/${AGENT_ID}`);
  });

  it("starts a run, shows progress with Run disabled, then the finished run without a reload", async () => {
    const api: Api = { cases: [evalCase("c1", "SQL injection", "must_find", null)], runs: [], calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText("never run", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByText(/%/)).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Run evals" }));
    expect(await screen.findByRole("button", { name: "Running 1/3…" })).toBeDisabled();

    api.runs = [run("r3", "completed", metrics(0.9, 3))];
    expect(await screen.findByText("90%", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run evals" })).toBeEnabled();
  }, 10000);

  it("shows the empty state with Run disabled and no metric values when nothing exists", async () => {
    mockApi({ cases: [], runs: [], calls: [] });
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText(/Turn into eval case/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run evals" })).toBeDisabled();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("edits a case's name and deletes another after confirmation", async () => {
    const api: Api = {
      cases: [evalCase("c1", "SQL injection", "must_find", PASSED), evalCase("c2", "No style nits", "must_not_flag", FAILED)],
      runs: [run("r2", "completed", metrics(0.8, 2))],
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    await user.click((await screen.findAllByRole("button", { name: "Edit" }))[0] as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    const name = within(dialog).getByDisplayValue("SQL injection");
    await user.clear(name);
    await user.type(name, "Renamed");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "PATCH")?.body).toMatchObject({ name: "Renamed" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getAllByRole("button", { name: "Delete" })[0] as HTMLElement);
    expect(api.calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("SQL injection")).toBeNull());
    expect(api.calls.some((c) => c.method === "DELETE")).toBe(true);
  });
});
