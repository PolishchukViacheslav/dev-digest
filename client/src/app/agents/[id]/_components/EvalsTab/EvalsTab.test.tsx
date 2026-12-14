import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCase, EvalCaseLastResult, EvalCaseRun, EvalCaseSummary, EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { EvalsTab } from "./EvalsTab";

const AGENT_ID = "ag1";
const AGENT = {
  id: AGENT_ID,
  name: "Security Reviewer",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "Be strict.",
  enabled: true,
  version: 3,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
};

/** src/a.ts adds lines 10-12 (new-file numbering). */
const DIFF_A = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -9,2 +9,5 @@", " a", "+b", "+c", "+d", " e"].join("\n");
/** src/config.ts adds line 11. */
const DIFF_NEW = ["--- a/src/config.ts", "+++ b/src/config.ts", "@@ -10,3 +10,4 @@", " a", "+b", " c", " d"].join("\n");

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
    agent_name: "Security Reviewer",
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

function last(status: EvalCaseLastResult["status"], matches: number): EvalCaseLastResult {
  return {
    run_id: "r2",
    status,
    error: null,
    matches,
    findings: matches + 1,
    duration_ms: 1800,
    cost_usd: 0.02,
    finished_at: "2026-12-10T10:01:00Z",
  };
}

function evalCase(
  id: string,
  name: string,
  type: "must_find" | "must_not_flag",
  lastResult: EvalCaseSummary["last_result"],
): EvalCaseSummary {
  return {
    id,
    agent_id: AGENT_ID,
    skill_id: null,
    name,
    expectation: { type, file: "src/a.ts", start_line: 10, end_line: 12, severity: "CRITICAL", category: "security", title: null },
    source: null,
    notes: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: lastResult,
  };
}

function caseRun(c: EvalCaseSummary): EvalCaseRun {
  return {
    run_id: "case-run-1",
    case_id: c.id,
    agent_id: AGENT_ID,
    agent_name: "Security Reviewer",
    agent_version: 3,
    provider: "openai",
    model: "gpt-4.1",
    started_at: "2026-12-14T10:00:00Z",
    finished_at: "2026-12-14T10:00:02Z",
    result: {
      case_id: c.id,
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
  };
}

type Call = { method: string; path: string; body?: unknown };
type Api = {
  cases: EvalCaseSummary[];
  runs: EvalRunSummary[];
  calls: Call[];
  /** Holds the answer of POST …/eval-cases/:id/runs until the test releases it. */
  caseRunGate?: Promise<void>;
};

function mockApi(api: Api) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      api.calls.push({ method, path, body });
      const base = `/agents/${AGENT_ID}`;
      if (path === base) return jsonResponse(AGENT);
      if (path === `${base}/eval-cases` && method === "GET") return jsonResponse(api.cases);
      if (path === `${base}/eval-cases` && method === "POST") {
        const created: EvalCase = {
          ...evalCase("c9", body.name, body.expectation.type, null),
          expectation: body.expectation,
          input: { ...body.input, files: ["src/config.ts"] },
        };
        api.cases = [...api.cases, created];
        return jsonResponse(created, 201);
      }
      if (path === `${base}/eval-runs` && method === "GET") return jsonResponse({ runs: api.runs, callout: null });
      if (path === `${base}/eval-runs` && method === "POST") {
        api.runs = [run("r3", "running", null, 1), ...api.runs];
        return jsonResponse(api.runs[0], 202);
      }
      const runMatch = /^\/agents\/ag1\/eval-cases\/([^/]+)\/runs$/.exec(path);
      if (runMatch && method === "POST") {
        await api.caseRunGate;
        const c = api.cases.find((x) => x.id === runMatch[1]);
        if (!c) return jsonResponse({ error: { code: "not_found", message: "no case" } }, 404);
        api.cases = api.cases.map((x) => (x.id === c.id ? { ...x, last_result: last("passed", 1) } : x));
        return jsonResponse(caseRun(c));
      }
      const caseMatch = /^\/agents\/ag1\/eval-cases\/([^/]+)$/.exec(path);
      const found = caseMatch ? api.cases.find((x) => x.id === caseMatch[1]) : undefined;
      if (found && method === "GET") {
        return jsonResponse({ ...found, input: { diff: DIFF_A, files: ["src/a.ts"], pr: { title: "Add b", description: "" } } });
      }
      if (found && method === "PATCH") {
        api.cases = api.cases.map((x) => (x.id === found.id ? { ...x, ...body } : x));
        return jsonResponse({ ...found, ...body });
      }
      if (found && method === "DELETE") {
        api.cases = api.cases.filter((x) => x.id !== found.id);
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

const posts = (api: Api, path: string) => api.calls.filter((c) => c.method === "POST" && c.path === path);

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("Agent Editor — Evals tab", () => {
  it("lists cases with outcome, expectation line and tag, N / M passing over all cases, tiles and the dashboard link", async () => {
    mockApi({
      cases: [
        evalCase("c1", "SQL injection", "must_find", last("passed", 1)),
        evalCase("c2", "No style nits", "must_not_flag", last("failed", 1)),
        evalCase("c3", "service-role-in-client", "must_find", null),
      ],
      runs: [run("r2", "completed", metrics(0.8, 2)), run("r1", "completed", metrics(0.6, 1))],
      calls: [],
    });
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText("SQL injection")).toBeInTheDocument();
    // M counts every case, also the one that never ran.
    expect(screen.getByText("1 / 3 passing")).toBeInTheDocument();
    expect(screen.getByText("expected ≥ 1 finding at src/a.ts:10-12, got 1")).toBeInTheDocument();
    expect(screen.getByText("expected 0 findings at src/a.ts:10-12, got 1")).toBeInTheDocument();
    const neverRun = screen.getByText("service-role-in-client").closest("li") as HTMLElement;
    expect(within(neverRun).getAllByText("never run").length).toBeGreaterThan(0);
    expect(screen.getAllByText("CRITICAL · security")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Run case SQL injection" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Edit SQL injection" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete SQL injection" })).toBeEnabled();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("▲ 20 pts")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View full dashboard/ })).toHaveAttribute("href", `/eval/agents/${AGENT_ID}`);
  });

  it("Run all evals starts a run, shows progress with the button disabled, then the finished run without a reload", async () => {
    const api: Api = { cases: [evalCase("c1", "SQL injection", "must_find", null)], runs: [], calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText("SQL injection")).toBeInTheDocument();
    expect(screen.queryByText(/%/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Run all evals" }));
    expect(await screen.findByRole("button", { name: "Running 1/3…" })).toBeDisabled();
    expect(posts(api, `/agents/${AGENT_ID}/eval-runs`)).toHaveLength(1);

    api.runs = [run("r3", "completed", metrics(0.9, 3))];
    expect(await screen.findByText("90%", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled();
  }, 10000);

  it("shows the empty state with Run all evals disabled, New eval case available and no metric values", async () => {
    mockApi({ cases: [], runs: [], calls: [] });
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    expect(await screen.findByText(/Create one with New eval case/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "New eval case" })).toBeEnabled();
    expect(screen.queryByText(/passing/)).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("New eval case: a pasted diff lists its file, the skeleton fills the expectation, Save POSTs the manual case", async () => {
    const api: Api = { cases: [], runs: [], calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("button", { name: "New eval case" }));
    const dialog = await screen.findByRole("dialog", { name: "New eval case" });
    expect(await within(dialog).findByText("Security Reviewer · simulate a PR and assert the expected output")).toBeInTheDocument();
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "stripe-key-leak");
    await user.click(within(dialog).getByRole("textbox", { name: "Unified diff" }));
    await user.paste(DIFF_NEW);
    await user.click(within(dialog).getByRole("button", { name: "Files" }));
    expect(within(dialog).getByText("src/config.ts", { selector: "li" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Finding skeleton" }));
    expect(within(dialog).getByText("valid JSON")).toBeInTheDocument();
    // The controls follow the JSON the skeleton wrote.
    expect(within(dialog).getByRole("combobox", { name: "File" })).toHaveValue("src/config.ts");
    expect(within(dialog).getByRole("spinbutton", { name: "Start line" })).toHaveValue(11);
    expect(save).toBeEnabled();

    await user.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts(api, `/agents/${AGENT_ID}/eval-cases`)[0]?.body).toEqual({
      name: "stripe-key-leak",
      expectation: {
        type: "must_find",
        file: "src/config.ts",
        start_line: 11,
        end_line: 11,
        severity: "WARNING",
        category: "bug",
        title: "",
      },
      input: { diff: DIFF_NEW, pr: { title: "", description: "" } },
    });
    expect(await screen.findByText("stripe-key-leak")).toBeInTheDocument();
    // Run on save is off by default: saving starts no model call.
    expect(api.calls.some((c) => c.path.endsWith("/runs"))).toBe(false);
  });

  it("a row's Run case posts to …/eval-cases/c1/runs, shows the row as running, then its new outcome", async () => {
    let release = () => {};
    const api: Api = {
      cases: [evalCase("c1", "SQL injection", "must_find", null)],
      runs: [],
      calls: [],
      caseRunGate: new Promise<void>((resolve) => {
        release = resolve;
      }),
    };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    const runButton = await screen.findByRole("button", { name: "Run case SQL injection" });
    await user.click(runButton);
    const row = screen.getByText("SQL injection").closest("li") as HTMLElement;
    expect(await within(row).findByText("Running case…")).toBeInTheDocument();
    expect(runButton).toBeDisabled();
    expect(posts(api, `/agents/${AGENT_ID}/eval-cases/c1/runs`)[0]?.body).toEqual({});

    release();
    expect(await within(row).findByText("expected ≥ 1 finding at src/a.ts:10-12, got 1")).toBeInTheDocument();
    expect(runButton).toBeEnabled();
  });

  it("Edit loads the case, the type control rewrites the JSON, Save PATCHes and Run on save runs the saved case", async () => {
    const api: Api = {
      cases: [evalCase("c1", "SQL injection", "must_find", last("passed", 1))],
      runs: [],
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("button", { name: "Edit SQL injection" }));
    const dialog = await screen.findByRole("dialog", { name: "Eval case · SQL injection" });
    expect(api.calls.some((c) => c.method === "GET" && c.path === `/agents/${AGENT_ID}/eval-cases/c1`)).toBe(true);
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue("SQL injection");
    // The saved case's last result is shown under the expectation.
    expect(within(dialog).getByText(/Last run passed/).parentElement).toHaveTextContent(
      "Last run passed · expected ≥ 1 finding at src/a.ts:10-12, got 1 · 1.8s · $0.02",
    );

    await user.click(within(dialog).getByRole("radio", { name: "Must not flag" }));
    expect(within(dialog).getByRole("textbox", { name: "Expected output" })).toHaveDisplayValue(/"must_not_flag"/);
    await user.click(within(dialog).getByRole("switch", { name: "Run on save" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const patch = api.calls.find((c) => c.method === "PATCH");
    expect(patch?.path).toBe(`/agents/${AGENT_ID}/eval-cases/c1`);
    expect(patch?.body).toMatchObject({ name: "SQL injection", expectation: { type: "must_not_flag" } });
    // The input did not change, so it is not sent.
    expect(patch?.body).not.toHaveProperty("input");
    await waitFor(() => expect(posts(api, `/agents/${AGENT_ID}/eval-cases/c1/runs`)).toHaveLength(1));
  });

  it("deletes a case only after confirmation", async () => {
    const api: Api = {
      cases: [evalCase("c1", "SQL injection", "must_find", null), evalCase("c2", "No style nits", "must_not_flag", null)],
      runs: [],
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<EvalsTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("button", { name: "Delete No style nits" }));
    expect(api.calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("No style nits")).toBeNull());
    expect(api.calls.find((c) => c.method === "DELETE")?.path).toBe(`/agents/${AGENT_ID}/eval-cases/c2`);
    expect(screen.getByText("SQL injection")).toBeInTheDocument();
  });
});
