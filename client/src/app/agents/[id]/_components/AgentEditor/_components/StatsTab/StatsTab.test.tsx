import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentStats, CiRefreshResult, CostSummary, RunTrace } from "@devdigest/shared";
import { useRefetchAgentStats } from "@/lib/hooks/useRefetchAgentStats";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { StatsTab } from "./StatsTab";

// The agent page URL: tests set `nav.search`; the picker and closing a trace navigate through `nav.router`.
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
  // Only Date: the caption's year and "now" follow a fixed day; timers stay real for findBy/waitFor.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  nav.search = "tab=stats";
  nav.router.replace.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bucket = (
  day: number,
  c: number,
  w: number,
  s: number,
  flags: { now?: boolean; upcoming?: boolean } = {},
) => ({
  start: `2026-11-${String(28 + day * 5 - 5).padStart(2, "0")}T00:00:00.000Z`,
  end: `2026-12-${String(day * 5 - 2).padStart(2, "0")}T00:00:00.000Z`,
  in_progress: flags.now ?? false,
  upcoming: flags.upcoming ?? false,
  CRITICAL: c,
  WARNING: w,
  SUGGESTION: s,
});

const COST: CostSummary = {
  total_usd: 5.68,
  avg_usd: 0.04,
  billed_usd: 3,
  estimated_usd: 2.68,
  runs_with_cost: 137,
  runs_billed: 80,
  runs_estimated: 57,
  runs_source_unrecorded: 10,
  runs_without_cost: 5,
  basis: "mixed",
};

const STATS: AgentStats = {
  agent_id: "ag1",
  agent_name: "Security Reviewer",
  window_days: 30,
  window: {
    kind: "preset",
    preset_days: 30,
    days: 30,
    from: "2026-11-28",
    to: "2026-12-27",
    start: "2026-11-28T00:00:00.000Z",
    end: "2026-12-27T12:00:00.000Z",
    ends_now: true,
    previous_start: "2026-10-29T00:00:00.000Z",
    series_unit: "day",
  },
  data_since: "2026-06-01T11:42:00Z",
  small_sample: false,
  runs_local: 100,
  runs_ci: 42,
  runs: 142,
  last_run_at: "2026-12-26T12:14:00Z",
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
  cost: COST,
  findings_by_severity: { CRITICAL: 9, WARNING: 35, SUGGESTION: 51 },
  runs_series: [
    { start: "2026-12-24T00:00:00.000Z", value: 3 },
    { start: "2026-12-25T00:00:00.000Z", value: 5 },
    { start: "2026-12-26T00:00:00.000Z", value: 4 },
  ],
  findings_by_bucket: [
    bucket(1, 2, 5, 8),
    bucket(2, 1, 7, 6),
    bucket(3, 3, 4, 9),
    bucket(4, 0, 6, 11),
    bucket(5, 2, 8, 7, { now: true }),
    bucket(6, 0, 0, 0, { upcoming: true }),
  ],
  findings_by_category: [
    { category: "security", count: 3 },
    { category: "bug", count: 1 },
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
      ran_at: "2026-12-26T12:14:00Z",
      source: "local",
      repo: "acme/payments-api",
      pr_number: 482,
      tokens: 16200,
      cost_usd: 0.06,
      cost_source: "provider",
      findings_count: 3,
      status: "done",
    },
    {
      run_id: "run-ci",
      ran_at: "2026-12-26T11:42:00Z",
      source: "ci",
      repo: "acme/payments-api",
      pr_number: 479,
      tokens: 512,
      cost_usd: 0.07,
      cost_source: "estimate",
      findings_count: 0,
      status: "done",
    },
    {
      run_id: "run-old",
      ran_at: "2026-12-25T12:30:00Z",
      source: "ci",
      repo: "acme/payments-api",
      pr_number: 470,
      tokens: 900,
      cost_usd: 0.02,
      cost_source: "unrecorded",
      findings_count: 1,
      status: "done",
    },
    {
      run_id: "run-nocost",
      ran_at: "2026-12-24T12:30:00Z",
      source: "ci",
      repo: "acme/not-imported",
      pr_number: 7,
      tokens: null,
      cost_usd: null,
      cost_source: null,
      findings_count: null,
      status: "done",
    },
  ],
  trend: [],
};

const SYNC: CiRefreshResult = {
  accepted: 2,
  skipped: { rejected: 0, artifact_missing: 0, artifact_expired: 0, github_error: 0 },
  degraded: false,
  message: null,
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
  memory_pulled: [],
  specs_read: [],
  log: [],
};

/** The API: stats per query string (a handler may fail), recording every request as "METHOD path?query". */
function stubApi(statsFor: (query: string, call: number) => AgentStats | Response) {
  const calls: string[] = [];
  let statsCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      calls.push(`${init?.method ?? "GET"} ${u.pathname}${u.search}`);
      if (u.pathname === "/agents/ag1/stats") {
        const out = statsFor(u.search.slice(1), ++statsCalls);
        return out instanceof Response ? out : jsonResponse(out);
      }
      if (u.pathname === "/ci/refresh") return jsonResponse(SYNC);
      if (u.pathname.endsWith("/trace")) return jsonResponse(CI_TRACE);
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

/** The tab beside a button wired to the top-bar Refresh (the agent page passes it to AppShell). */
function Harness() {
  const refresh = useRefetchAgentStats();
  return (
    <>
      <button type="button" onClick={() => void refresh()}>
        Refresh
      </button>
      <StatsTab agentId="ag1" />
    </>
  );
}

const fail = () => jsonResponse({ error: { message: "stats store down" } }, 500);

describe("StatsTab", () => {
  it("computes every card and section for the window: local/CI split and sparkline, avg cost with provenance and its change, avg duration, accept rate based on N studio findings, skill and memory share captions, six parts with in progress and n findings in period, category donut with centre total and small sample, the window's runs", async () => {
    stubApi(() => STATS);
    renderWithProviders(<StatsTab agentId="ag1" />);

    // TOTAL RUNS counts local and CI together, with the series sparkline's text equivalent
    const runs = await screen.findByRole("article", { name: "TOTAL RUNS" });
    expect(within(runs).getByText("142")).toBeInTheDocument();
    expect(within(runs).getByText("100 local · 42 CI")).toBeInTheDocument();
    expect(within(runs).getByText("Runs per day: 3, 5, 4")).toBeInTheDocument();

    // AVG COST / RUN: provenance (mixed → estimated with the split and unrecorded runs), change, runs without cost
    const cost = screen.getByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText("$0.04")).toBeInTheDocument();
    expect(within(cost).getByText("estimated")).toBeInTheDocument();
    expect(within(cost).getByText(/^billed .* · estimated /)).toBeInTheDocument();
    expect(within(cost).getByText("10 runs · source not recorded")).toBeInTheDocument();
    expect(within(cost).getByText("5 runs without cost")).toBeInTheDocument();
    expect(within(cost).getByText("-$0.01")).toHaveStyle({ color: "var(--ok)" });
    expect(within(cost).getByText("against the previous 30 days", { exact: false })).toBeInTheDocument();

    expect(
      within(screen.getByRole("article", { name: "AVG DURATION" })).getByText("6.2"),
    ).toBeInTheDocument();

    // ACCEPT RATE: x% (accepted/decided), based on the studio findings, undecided on hover
    const accept = screen.getByRole("article", { name: "ACCEPT RATE" });
    expect(within(accept).getByText("78% (39/50)")).toHaveStyle({ color: "var(--ok)", whiteSpace: "nowrap" });
    const basedOn = within(accept).getByText("based on 50 studio findings");
    expect(basedOn).toHaveAttribute("title", "12 undecided");

    // skills and memory: captions say what the share means
    expect(screen.getByText("Share of runs where the model applied the skill")).toBeInTheDocument();
    expect(screen.getByText("92%")).toBeInTheDocument();
    expect(screen.getByText("Share of runs where this entry was pulled into the prompt")).toBeInTheDocument();
    expect(screen.getByText("No memory pulled in this period")).toBeInTheDocument();

    // six parts of the window: d1…d6, the part with now in progress, the one after it upcoming
    expect(screen.getByText("79 findings in period")).toBeInTheDocument();
    expect(screen.getByTitle(/^d1 Nov 28 – Dec 2: 2 critical, 5 warning, 8 suggestion/)).toBeInTheDocument();
    expect(screen.getByTitle(/^d5 .*\(in progress\)$/)).toBeInTheDocument();
    expect(screen.getByTitle(/^d6 .*\(upcoming\)$/)).toBeInTheDocument();
    expect(screen.getAllByText("in progress").length).toBeGreaterThan(0);
    expect(screen.getAllByText("upcoming").length).toBeGreaterThan(0);

    // category donut: the total in the centre, "count · share" in the legend, small sample under 5 findings
    expect(screen.getByText("4 findings")).toBeInTheDocument();
    expect(screen.getByText("3 · 75%")).toBeInTheDocument();
    expect(screen.getByText("1 · 25%")).toBeInTheDocument();
    expect(screen.getByText("small sample")).toBeInTheDocument();

    // the window's runs
    expect(screen.getAllByRole("row")).toHaveLength(1 + STATS.run_history.length);
  });

  it("a one-day window reads previous 1 day, not 1 days", async () => {
    stubApi(() => ({ ...STATS, window: { ...STATS.window, preset_days: 1, days: 1 } }));
    renderWithProviders(<StatsTab agentId="ag1" />);
    const cost = await screen.findByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText(/against the previous 1 day$/)).toBeInTheDocument();
  });

  it("shows Not enough history to compare when the previous window has no known cost", async () => {
    stubApi(() => ({ ...STATS, avg_cost_prev_usd: null }));
    renderWithProviders(<StatsTab agentId="ag1" />);
    const cost = await screen.findByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText("Not enough history to compare")).toBeInTheDocument();
    expect(within(cost).queryByText(/^[+-]\$/)).not.toBeInTheDocument();
  });

  it("an agent without runs in the window shows the empty state naming the window with a longer-range action", async () => {
    stubApi(() => ({ ...STATS, runs: 0, runs_local: 0, runs_ci: 0, run_history: [] }));
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<StatsTab agentId="ag1" />);

    expect(await screen.findByText("No runs in 30 days · Nov 28 – now")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    // the picker and Sync CI stay usable
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Show 90 days" }));
    expect(nav.router.replace).toHaveBeenCalledWith("/agents/ag1?tab=stats&days=90", { scroll: false });
    unmount();

    // already 90 days: the action opens the custom range form
    nav.search = "tab=stats&days=90";
    stubApi(() => ({
      ...STATS,
      runs: 0,
      run_history: [],
      window: { ...STATS.window, preset_days: 90, days: 90 },
    }));
    renderWithProviders(<StatsTab agentId="ag1" />);
    await user.click(await screen.findByRole("button", { name: "Custom range" }));
    expect(await screen.findByLabelText("From")).toBeInTheDocument();
  });

  it("an agent that never ran says so and offers no longer period", async () => {
    stubApi(() => ({ ...STATS, runs: 0, runs_local: 0, runs_ci: 0, run_history: [], data_since: null }));
    renderWithProviders(<StatsTab agentId="ag1" />);

    expect(await screen.findByText("This agent has not run yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show 90 days" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Pick a longer period/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeEnabled();
  });

  it("run history marks billed, est. and source not recorded per run", async () => {
    stubApi(() => STATS);
    renderWithProviders(<StatsTab agentId="ag1" />);
    await screen.findByRole("article", { name: "TOTAL RUNS" });

    const row = (pr: string) => screen.getByRole("row", { name: new RegExp(`#${pr}\\b`) });
    expect(within(row("482")).getByText("billed")).toBeInTheDocument();
    expect(within(row("479")).getByText("est.")).toBeInTheDocument();
    expect(within(row("470")).getByText("est. · source not recorded")).toBeInTheDocument();
    // an unknown cost is "—" with no provenance, never $0.00
    const unknown = row("7");
    expect(within(unknown).queryByText("$0.00")).not.toBeInTheDocument();
    expect(within(unknown).queryByText(/billed|est\./)).not.toBeInTheDocument();
    expect(within(row("482")).getByRole("link", { name: "View trace" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=stats&trace=run-local",
    );
  });

  it("runs without cost are counted, never $0.00", async () => {
    stubApi(() => ({
      ...STATS,
      avg_cost_usd: null,
      avg_cost_prev_usd: null,
      total_cost_usd: null,
      cost: {
        ...COST,
        total_usd: null,
        avg_usd: null,
        billed_usd: 0,
        estimated_usd: 0,
        runs_with_cost: 0,
        runs_billed: 0,
        runs_estimated: 0,
        runs_source_unrecorded: 0,
        runs_without_cost: 142,
        basis: "none",
      },
    }));
    renderWithProviders(<StatsTab agentId="ag1" />);
    const cost = await screen.findByRole("article", { name: "AVG COST / RUN" });
    expect(within(cost).getByText("142 runs without cost")).toBeInTheDocument();
    expect(within(cost).queryByText("$0.00")).not.toBeInTheDocument();
    expect(within(cost).queryByText("billed")).not.toBeInTheDocument();
  });

  it("pending and Retry show skeletons with no figure", async () => {
    // the first request fails, the Retry request stays pending until released
    let release: (r: Response) => void = () => {};
    let statsCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        if (new URL(String(url)).pathname !== "/agents/ag1/stats") return jsonResponse({}, 404);
        return ++statsCalls === 1 ? fail() : new Promise<Response>((res) => (release = res));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);

    // first load: skeletons, no figure
    expect(screen.getByRole("status", { name: "Loading agent stats" })).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();

    const alert = await screen.findByRole("alert");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));

    // during Retry: skeletons again, no error, no number
    expect(await screen.findByRole("status", { name: "Loading agent stats" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();

    release(jsonResponse(STATS));
    expect(await screen.findByRole("article", { name: "TOTAL RUNS" })).toBeInTheDocument();
  });

  it("a failed request shows the error with Retry, picker and Sync CI usable", async () => {
    stubApi((_q, call) => (call === 1 ? fail() : STATS));
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load this agent’s stats.");
    expect(alert).toHaveTextContent("stats store down");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Period: 30 days" })).toBeEnabled();

    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("article", { name: "TOTAL RUNS" })).toBeInTheDocument();
  });

  it("load, window change, Retry and Refresh send only GETs", async () => {
    const calls = stubApi((q, call) => (q === "days=7" && call === 2 ? fail() : STATS));
    const user = userEvent.setup();

    const view = renderWithProviders(<Harness />);
    await screen.findByRole("article", { name: "TOTAL RUNS" });

    // window change: the URL carries the new window, the request follows it (the first 7 days call fails)
    nav.search = "tab=stats&days=7";
    view.rerender(<Harness />);
    const alert = await screen.findByRole("alert");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await screen.findByRole("article", { name: "TOTAL RUNS" });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(calls.filter((c) => c === "GET /agents/ag1/stats?days=7")).toHaveLength(3));

    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(calls.every((c) => c.startsWith("GET "))).toBe(true);
    expect(calls).toContain("GET /agents/ag1/stats?days=30");
  });

  it("Sync CI sends one POST then one GET for the current window", async () => {
    nav.search = "tab=stats&days=7";
    const calls = stubApi(() => STATS);
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);
    await screen.findByRole("article", { name: "TOTAL RUNS" });
    expect(calls).toEqual(["GET /agents/ag1/stats?days=7"]);

    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(await screen.findByText("2 new CI runs")).toBeInTheDocument();
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls.slice(1)).toEqual(["POST /ci/refresh", "GET /agents/ag1/stats?days=7"]);
  });

  it("reads the window from the URL it was opened with and renders the shared picker and caption", async () => {
    nav.search = "tab=stats&from=2026-12-01&to=2026-12-10";
    const calls = stubApi(() => ({
      ...STATS,
      data_since: "2026-12-05T10:00:00Z",
      window: {
        ...STATS.window,
        kind: "custom",
        preset_days: null,
        days: 10,
        from: "2026-12-01",
        to: "2026-12-10",
        start: "2026-12-01T00:00:00.000Z",
        end: "2026-12-11T00:00:00.000Z",
        ends_now: false,
      },
    }));
    renderWithProviders(<StatsTab agentId="ag1" />);

    // the caption (the server's echoed window) and, once the stats are in, the "No data before" note
    expect(await screen.findByText(/No data before Dec 5/)).toBeInTheDocument();
    expect(screen.getAllByText(/^Dec 1 – Dec 10/)).toHaveLength(2); // caption and picker button
    expect(calls).toEqual(["GET /agents/ag1/stats?from=2026-12-01&to=2026-12-10"]);
    expect(screen.getByRole("button", { name: "Period: Dec 1 – Dec 10" })).toBeInTheDocument();
  });

  it("opens a CI run's trace in place from ?trace= and Close drops only the param", async () => {
    nav.search = "tab=stats&trace=run-ci";
    stubApi(() => STATS);
    const user = userEvent.setup();
    renderWithProviders(<StatsTab agentId="ag1" />);

    const drawer = await screen.findByRole("dialog", { name: /Agent run/ });
    // the Stats tab stays rendered under the drawer
    expect(await screen.findByRole("article", { name: "TOTAL RUNS", hidden: true })).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(nav.router.replace).toHaveBeenCalledWith("/agents/ag1?tab=stats", { scroll: false });
  });
});
