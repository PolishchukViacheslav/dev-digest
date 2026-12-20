import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentStats, RunTrace } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { StatsTab } from "./StatsTab";

// The agent page URL: tests set `nav.search`; closing the trace navigates through `nav.router`.
const nav = vi.hoisted(() => ({
  search: "tab=stats",
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/agents/ag1",
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => nav.router,
}));

beforeEach(() => {
  nav.search = "tab=stats";
  nav.router.replace.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const week = (label: string, c: number, w: number, s: number) => ({
  label,
  CRITICAL: c,
  WARNING: w,
  SUGGESTION: s,
});

const STATS: AgentStats = {
  agent_id: "ag1",
  agent_name: "Security Reviewer",
  window_days: 30,
  runs_local: 100,
  runs_ci: 42,
  runs: 142,
  last_run_at: "2026-06-01T12:14:00Z",
  findings_total: 95,
  accepted: 39,
  dismissed: 11,
  pending: 12,
  accept_rate: 0.78,
  dismiss_rate: 0.22,
  avg_findings_per_run: 0.67,
  total_cost_usd: 5.68,
  avg_cost_usd: 0.04,
  avg_latency_ms: 6200,
  avg_cost_prev_usd: 0.05,
  accept_rate_prev: 0.7,
  findings_by_severity: { CRITICAL: 9, WARNING: 35, SUGGESTION: 51 },
  runs_by_day: [
    { label: "2026-05-30", value: 3 },
    { label: "2026-05-31", value: 5 },
    { label: "2026-06-01", value: 4 },
  ],
  findings_by_week: [
    week("w1", 2, 5, 8),
    week("w2", 1, 7, 6),
    week("w3", 3, 4, 9),
    week("w4", 0, 6, 11),
    week("w5", 2, 8, 7),
    week("w6", 1, 5, 10),
  ],
  findings_by_category: [
    { category: "security", count: 48 },
    { category: "bug", count: 22 },
  ],
  top_skills: [
    { name: "secret-leakage-gate", share: 0.92 },
    { name: "lethal-trifecta", share: 0.88 },
  ],
  top_memory: [],
  task_count: 12,
  run_history: [
    {
      run_id: "run-local",
      ran_at: "2026-06-01T12:14:00Z",
      source: "local",
      repo: "acme/payments-api",
      pr_number: 482,
      tokens: 16200,
      cost_usd: 0.06,
      findings_count: 3,
      status: "done",
    },
    {
      run_id: "run-ci",
      ran_at: "2026-06-01T11:42:00Z",
      source: "ci",
      repo: "acme/payments-api",
      pr_number: 479,
      tokens: 512,
      cost_usd: 0.07,
      findings_count: 0,
      status: "done",
    },
    {
      run_id: "run-elsewhere",
      ran_at: "2026-05-31T12:30:00Z",
      source: "ci",
      repo: "acme/not-imported",
      pr_number: 7,
      tokens: null,
      cost_usd: null,
      findings_count: null,
      status: "done",
    },
  ],
  trend: [],
};

/** The stored trace of the CI run, as the CI ingest writes it. */
const CI_TRACE: RunTrace = {
  config: {
    agent: "Security Reviewer",
    version: "3",
    provider: "openrouter",
    model: "m-1",
    pr: 479,
    source: "ci",
    commit_sha: "0123456789abcdef0123456789abcdef01234567",
    config_sha: null,
    runner_version: "1.2.3",
    dependencies: { reviewer_core: "0.4.0", node: "22.1.0" },
    repository: "acme/payments-api",
    actions_run_url: "https://github.com/acme/payments-api/actions/runs/9001",
  },
  stats: {
    duration_ms: 4000,
    tokens_in: 400,
    tokens_out: 112,
    findings: 0,
    grounding: "0/0 passed",
    cost_usd: 0.07,
  },
  prompt_assembly: { system: "", user: "", skills: "### Skill: sql-injection (ci)" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [{ id: "m1", scope: "repo", kind: "convention", text: "use parameters", pr: null }],
  specs_read: [],
  log: [{ t: "00.10", kind: "info", msg: "[agent-runner] memory: 1 of 1 entries" }],
};

/** The API: the agent's stats (first `failures` calls fail with a 500) and the CI run's trace. */
function stubApi(stats: AgentStats, failures = 0) {
  let statsCalls = 0;
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/agents/ag1/stats?days=30")) {
      statsCalls++;
      return statsCalls <= failures
        ? jsonResponse({ error: { message: "stats store down" } }, 500)
        : jsonResponse(stats);
    }
    if (url.endsWith("/runs/run-ci/trace")) return jsonResponse(CI_TRACE);
    return jsonResponse({ error: { message: "not found" } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("StatsTab", () => {
  it("shows the last 30 days of local and CI runs: KPI cards, usage, findings and the run history with trace links", async () => {
    stubApi(STATS);
    renderWithProviders(<StatsTab agentId="ag1" />);

    // CI-AC27: TOTAL RUNS (30D) counts local and CI runs together and has a daily sparkline with a text equivalent
    const runs = await screen.findByRole("article", { name: "TOTAL RUNS (30D)" });
    expect(within(runs).getByText("142")).toBeInTheDocument();
    expect(within(runs).getByText("100 local · 42 CI")).toBeInTheDocument();
    expect(
      within(runs).getByText("Runs per day over the last 30 days, oldest first: 3, 5, 4"),
    ).toBeInTheDocument();

    // CI-AC27 + Q25: a lower average cost than the previous 30 days is shown green
    const cost = screen.getByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText("$0.04")).toBeInTheDocument();
    expect(within(cost).getByText("-$0.01")).toHaveStyle({ color: "var(--ok)" });
    expect(within(cost).getByText("-$0.01 against the previous 30 days")).toBeInTheDocument();

    // CI-AC27: average duration in seconds
    const duration = screen.getByRole("article", { name: "AVG DURATION" });
    expect(duration).toHaveTextContent("6.2s");

    // CI-AC26/27: the accept rate with its ring and its denominator
    const accept = screen.getByRole("article", { name: "ACCEPT RATE" });
    expect(accept).toHaveTextContent("78%");
    expect(within(accept).getByText("39/50 triaged in studio · 12 untriaged")).toBeInTheDocument();

    // CI-AC28: skills as a share of runs; memory empty → its own message
    expect(screen.getByText("secret-leakage-gate")).toBeInTheDocument();
    expect(screen.getByText("92%")).toBeInTheDocument();
    expect(screen.getByText("No memory pulled yet")).toBeInTheDocument();

    // CI-AC28: six weekly stacked bars, count on hover, legend Critical / Warning / Suggestion
    for (const label of ["w1", "w2", "w3", "w4", "w5", "w6"])
      expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getAllByTitle("Critical: 3")).toHaveLength(1);
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("Warning")).toBeInTheDocument();
    expect(screen.getByText("Suggestion")).toBeInTheDocument();

    // CI-AC28: the category donut's legend shows counts, not currency
    expect(screen.getByText("security")).toBeInTheDocument();
    expect(screen.getByText("48")).toBeInTheDocument();
    expect(screen.queryByText("$48.00")).not.toBeInTheDocument();

    // CI-AC29: run history with a grey "local" and an amber "CI" badge, each "View trace" opening that run's
    // trace on this page (`?trace=`, the Stats tab stays open underneath)
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    const [localRow, ciRow, elsewhereRow] = rows as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(localRow).getByText("#482")).toBeInTheDocument();
    expect(within(localRow).getByText("16.2K")).toBeInTheDocument();
    expect(within(localRow).getByText("$0.06")).toBeInTheDocument();
    expect(within(localRow).getByText("local")).toHaveStyle({ color: "var(--text-secondary)" });
    expect(within(localRow).getByRole("link", { name: "View trace" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=stats&trace=run-local",
    );
    expect(within(ciRow).getByText("512")).toBeInTheDocument();
    expect(within(ciRow).getByText("CI")).toHaveStyle({ color: "var(--warn)" });
    expect(within(ciRow).getByRole("link", { name: "View trace" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=stats&trace=run-ci",
    );
    // a run in a repository that is not imported in the studio opens its trace too; unknown cost is never $0
    expect(within(elsewhereRow).getByRole("link", { name: "View trace" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=stats&trace=run-elsewhere",
    );
    expect(within(elsewhereRow).queryByText("$0.00")).not.toBeInTheDocument();
    // no trace is open until one is named in the URL
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens a CI run's trace in place from ?trace= with its CI provenance, and Close drops only the param (CI-AC29, CI-AC36)", async () => {
    nav.search = "tab=stats&trace=run-ci";
    stubApi(STATS);
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);

    // the drawer is titled with the agent and the PR the trace names
    const drawer = await screen.findByRole("dialog", { name: "Agent run · Security Reviewer" });
    expect(within(drawer).getByText("PR #479 · completed")).toBeInTheDocument();
    // CI-AC36: source, manifest version, short head commit, runner and dependency versions, Actions link
    expect(await within(drawer).findByText("Source")).toBeInTheDocument();
    expect(within(drawer).getByText("v3")).toBeInTheDocument();
    expect(within(drawer).getByText("0123456")).toHaveAttribute("title", CI_TRACE.config.commit_sha);
    expect(within(drawer).getByText("1.2.3")).toBeInTheDocument();
    expect(within(drawer).getByText("reviewer_core 0.4.0 · node 22.1.0")).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: "Open on GitHub Actions" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/actions/runs/9001",
    );
    // the Stats tab stays rendered under the drawer
    expect(screen.getByRole("article", { name: "TOTAL RUNS (30D)" })).toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    // closing keeps the tab and drops the trace, without scrolling the page
    expect(nav.router.replace).toHaveBeenCalledWith("/agents/ag1?tab=stats", { scroll: false });
  });

  it("shows an error with Retry when the stats cannot load, then the stats after a retry", async () => {
    stubApi(STATS, 1);
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);

    // NFR Resilience: the kit ErrorState with Retry (retries are off in tests)
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load this agent’s stats.");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("article", { name: "TOTAL RUNS (30D)" })).toBeInTheDocument();
  });

  it("shows 'No agent runs yet' for an agent that never ran, and — for an accept rate with nothing triaged", async () => {
    stubApi({ ...STATS, runs: 0, runs_local: 0, runs_ci: 0, run_history: [] });
    const { unmount } = renderWithProviders(<StatsTab agentId="ag1" />);
    expect(await screen.findByText("No agent runs yet")).toBeInTheDocument();
    unmount();

    // runs in the window, but no finding accepted or dismissed in the studio (CI-AC26)
    stubApi({ ...STATS, accepted: 0, dismissed: 0, pending: 5, accept_rate: null, avg_cost_prev_usd: 0.03 });
    renderWithProviders(<StatsTab agentId="ag1" />);
    const accept = await screen.findByRole("article", { name: "ACCEPT RATE" });
    expect(within(accept).getByText("—")).toBeInTheDocument();
    expect(within(accept).getByText("no triaged findings · 5 untriaged")).toBeInTheDocument();
    // Q25: a higher average cost than the previous period is shown red
    const cost = screen.getByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText("+$0.01")).toHaveStyle({ color: "var(--crit)" });
  });
});
