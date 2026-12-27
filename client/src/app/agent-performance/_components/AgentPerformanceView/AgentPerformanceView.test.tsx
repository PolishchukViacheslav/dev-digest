import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentPerformance, AgentStatsRow, CostSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { AgentPerformanceView } from "./AgentPerformanceView";

// The shell's top-bar Refresh is shown when a screen passes `onRefresh`.
vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children, onRefresh }: { children: React.ReactNode; onRefresh?: () => void }) => (
    <div>
      {onRefresh && (
        <button type="button" onClick={onRefresh}>
          Refresh
        </button>
      )}
      {children}
    </div>
  ),
}));

// A tiny URL: `router.replace` writes the query, `useSearchParams` re-renders on it.
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    search: "",
    listeners,
    set(search: string) {
      nav.search = search;
      for (const l of listeners) l();
    },
  };
});
vi.mock("next/navigation", async () => {
  const React = await import("react");
  const subscribe = (l: () => void) => {
    nav.listeners.add(l);
    return () => nav.listeners.delete(l);
  };
  const router = { replace: (url: string) => nav.set(url.split("?")[1] ?? ""), push: vi.fn() };
  return {
    useSearchParams: () =>
      new URLSearchParams(
        React.useSyncExternalStore(
          subscribe,
          () => nav.search,
          () => nav.search,
        ),
      ),
    usePathname: () => "/agent-performance",
    useRouter: () => router,
  };
});

beforeEach(() => nav.set(""));
afterEach(() => vi.unstubAllGlobals());

// ---- fixtures -------------------------------------------------------------

const NO_COST: CostSummary = {
  total_usd: null,
  avg_usd: null,
  billed_usd: 0,
  estimated_usd: 0,
  runs_with_cost: 0,
  runs_billed: 0,
  runs_estimated: 0,
  runs_source_unrecorded: 0,
  runs_without_cost: 0,
  basis: "none",
};
const BILLED = (usd: number, runs: number): CostSummary => ({
  ...NO_COST,
  total_usd: usd,
  avg_usd: usd / runs,
  billed_usd: usd,
  runs_with_cost: runs,
  runs_billed: runs,
  basis: "billed",
});

const recentRun = (
  duration_ms: number,
  cost_usd: number | null,
  cost_source: "provider" | "estimate" | null,
) => ({
  ran_at: "2026-12-19T10:00:00Z",
  duration_ms,
  cost_usd,
  cost_source,
});

const row = (over: Partial<AgentStatsRow>): AgentStatsRow => ({
  agent_id: "a-x",
  name: "Agent",
  enabled: true,
  runs: 0,
  runs_local: 0,
  runs_ci: 0,
  avg_cost_usd: null,
  avg_duration_ms: null,
  cost: NO_COST,
  accepted: 0,
  dismissed: 0,
  pending: 0,
  accept_rate: null,
  accept_rate_prev: null,
  decided_prev: 0,
  small_sample: true,
  cost_usd_prev: null,
  task_count: 0,
  last_run_at: null,
  recent: [],
  ...over,
});

const SECURITY = row({
  agent_id: "a-sec",
  name: "Security Reviewer",
  runs: 142,
  runs_local: 100,
  runs_ci: 42,
  avg_cost_usd: 0.04,
  avg_duration_ms: 6200,
  cost: BILLED(5.68, 142),
  accepted: 39,
  dismissed: 11,
  pending: 12,
  accept_rate: 0.78,
  accept_rate_prev: 0.7,
  decided_prev: 20,
  small_sample: false,
  task_count: 12,
  last_run_at: "2026-12-20T09:00:00Z",
  // newest first, as served
  recent: [
    recentRun(6300, 0.04, "provider"),
    recentRun(6100, 0.04, "provider"),
    recentRun(6400, 0.04, "provider"),
    recentRun(6200, 0.04, "provider"),
    recentRun(6000, 0.04, "provider"),
  ],
});
const PERFORMANCE = row({
  agent_id: "a-perf",
  name: "Performance Reviewer",
  runs: 87,
  runs_local: 87,
  avg_cost_usd: 0.05,
  avg_duration_ms: 7100,
  cost: {
    ...BILLED(3.06, 87),
    billed_usd: 1.72,
    estimated_usd: 1.34,
    basis: "mixed",
    runs_estimated: 30,
    runs_billed: 57,
  },
  accepted: 16,
  dismissed: 9,
  pending: 3,
  accept_rate: 0.64,
  accept_rate_prev: 0.7,
  decided_prev: 12,
  small_sample: false,
  task_count: 8,
  last_run_at: "2026-12-20T08:00:00Z",
  recent: [recentRun(7000, 0.05, "estimate"), recentRun(7200, null, null)],
});
const MENTOR = row({ agent_id: "a-mentor", name: "Custom Mentor", enabled: false });

const windowOf = (days: 1 | 7 | 30 | 90) => ({
  kind: "preset" as const,
  preset_days: days,
  days,
  from: "2026-11-28",
  to: "2026-12-27",
  start: "2026-11-28T00:00:00.000Z",
  end: "2026-12-27T12:00:00.000Z",
  ends_now: true,
  previous_start: "2026-10-29T00:00:00.000Z",
  series_unit: "day" as const,
});

/** Mixed provenance: 3 runs without cost, 2 stored without a source. */
const MIXED_COST: CostSummary = {
  total_usd: 8.74,
  avg_usd: 8.74 / 220,
  billed_usd: 6.5,
  estimated_usd: 2.24,
  runs_with_cost: 220,
  runs_billed: 190,
  runs_estimated: 30,
  runs_source_unrecorded: 2,
  runs_without_cost: 3,
  basis: "mixed",
};

const PERF: AgentPerformance = {
  window_days: 30,
  window: windowOf(30),
  data_since: "2026-12-05T00:00:00Z",
  agent_count: 3,
  deleted_agent_runs: 6,
  agents: [SECURITY, PERFORMANCE, MENTOR],
  comparable: false,
  shared_task_count: 5,
  runs_total: 235,
  runs_series: [
    { start: "2026-12-18", value: 6 },
    { start: "2026-12-19", value: 9 },
    { start: "2026-12-20", value: 7 },
  ],
  cost_total_usd: 8.74,
  cost_total_prev_usd: 9.94,
  cost: MIXED_COST,
  totals: {
    accepted: 55,
    dismissed: 20,
    undecided: 15,
    decided: 75,
    accept_rate: 55 / 75,
    small_sample: false,
  },
  accept_rate_avg: 55 / 75,
  most_active_agent: {
    agent_id: "a-sec",
    name: "Security Reviewer",
    runs: 142,
    accepted: 39,
    dismissed: 11,
    accept_rate: 0.78,
    small_sample: false,
  },
  cost_by_agent: [
    { agent_id: "a-sec", label: "Security Reviewer", usd: 5.68, billed_usd: 5.68, estimated_usd: 0 },
    { agent_id: "a-perf", label: "Performance Reviewer", usd: 2.34, billed_usd: 1, estimated_usd: 1.34 },
    { agent_id: null, label: "Deleted agent", usd: 0.72, billed_usd: 0.72, estimated_usd: 0 },
  ],
  cost_by_model: [
    { label: "gpt-4.1", usd: 6.1, billed_usd: 6.1, estimated_usd: 0 },
    { label: "gpt-4o", usd: 2.44, billed_usd: 2.44, estimated_usd: 0 },
    { label: "Unknown model", usd: 0.2, billed_usd: 0, estimated_usd: 0.2 },
  ],
  cost_unknown_runs: 3,
};

// ---- fetch spy ------------------------------------------------------------

type Handler = (target: string, method: string, n: number) => Response | Promise<Response>;

/** Records `METHOD /path?query` per request; the handler answers. */
function stubApi(handler: Handler) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const u = new URL(String(url));
      const target = `${u.pathname}${u.search}`;
      calls.push(`${method} ${target}`);
      return handler(target, method, calls.length);
    }),
  );
  return calls;
}

/** GET /agent-performance answers per query string; anything else is a 404. */
const byQuery =
  (bodies: Record<string, AgentPerformance>): Handler =>
  (target) => {
    const body = bodies[target.replace("/agent-performance?", "")];
    return body ? jsonResponse(body) : jsonResponse({ error: { message: "not found" } }, 404);
  };

const REFRESH_OK = {
  accepted: 2,
  skipped: { rejected: 0, artifact_missing: 0, artifact_expired: 0, github_error: 0 },
  degraded: false,
  message: null,
};

const NAMES = ["Security Reviewer", "Performance Reviewer", "Custom Mentor"];
/** Agent names in table order. */
const tableOrder = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => NAMES.find((n) => within(r).getAllByRole("cell")[0]?.textContent?.startsWith(n)))
    .filter(Boolean);
const agentRow = (name: string) =>
  within(screen.getByRole("table")).getByText(name).closest("tr") as HTMLElement;
/** The `<th>` of a sortable column, found through its "Sort by <column>" button. */
const header = (column: string) =>
  screen.getByRole("button", { name: `Sort by ${column}` }).closest("th") as HTMLElement;

describe("AgentPerformanceView", () => {
  it("shows TOTAL RUNS with its sparkline, TOTAL COST with provenance and its change, AVG ACCEPT RATE based on N studio findings and MOST-ACTIVE AGENT", async () => {
    const calls = stubApi(byQuery({ "days=30": PERF }));
    renderWithProviders(<AgentPerformanceView />);

    expect(screen.getByRole("heading", { name: "Agent Performance" })).toBeInTheDocument();
    expect(
      screen.getByText("Which agents earn their keep — accept rate is the quality signal"),
    ).toBeInTheDocument();

    // E1: no window suffix on the labels; the caption names the window
    const runs = await screen.findByRole("article", { name: "TOTAL RUNS" });
    expect(within(runs).getByText("235")).toBeInTheDocument();
    expect(within(runs).getByText("Runs per day: 6, 9, 7")).toBeInTheDocument();
    expect(screen.getByText(/^30 days · /)).toBeInTheDocument();
    expect(screen.getByText(/No data before Dec 5/)).toBeInTheDocument();

    // TOTAL COST: cheaper than before → green change, mixed provenance, runs without cost
    const cost = screen.getByRole("article", { name: "TOTAL COST" });
    expect(within(cost).getByText("$8.74")).toBeInTheDocument();
    expect(within(cost).getByText("-$1.20")).toHaveStyle({ color: "var(--ok)" });
    expect(within(cost).getByText("estimated")).toBeInTheDocument();
    expect(within(cost).getByText("billed $6.50 · estimated $2.24")).toBeInTheDocument();
    expect(within(cost).getByText("3 runs without cost")).toBeInTheDocument();

    // AVG ACCEPT RATE: pooled over the decided studio findings, never a mean of the rows
    const avg = screen.getByRole("article", { name: "AVG ACCEPT RATE" });
    // the percentage is the big figure, the fraction follows as smaller muted text
    expect(within(avg).getByText("73%")).toHaveStyle({ color: "var(--ok)" });
    expect(within(avg).getByText("(55/75)")).toHaveStyle({
      color: "var(--text-muted)",
      whiteSpace: "nowrap",
    });
    expect(within(avg).getByText("based on 75 studio findings")).toHaveAttribute("title", "15 undecided");

    // MOST-ACTIVE AGENT: "<n> runs · <accept rate>"
    const most = screen.getByRole("article", { name: "MOST-ACTIVE AGENT" });
    expect(within(most).getByText("Security Reviewer")).toBeInTheDocument();
    expect(most).toHaveTextContent("142 runs · 78% (39/50)");

    // the toolbar's Sync CI is there, and the whole load was one GET for the URL's window
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeInTheDocument();
    expect(calls).toEqual(["GET /agent-performance?days=30"]);
  });

  it("shows Not enough history to compare when the previous period has no known cost, and a red change when the cost rose", async () => {
    stubApi(
      byQuery({
        "days=30": { ...PERF, cost_total_prev_usd: null },
        "days=7": { ...PERF, cost_total_prev_usd: 8.53 },
        "days=1": { ...PERF, window: windowOf(1), cost_total_prev_usd: 8.53 },
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    const cost = await screen.findByRole("article", { name: "TOTAL COST" });
    expect(within(cost).getByText("Not enough history to compare")).toBeInTheDocument();
    expect(within(cost).queryByText(/^[-+]\$/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    const rose = await screen.findByText("+$0.21");
    expect(rose).toHaveStyle({ color: "var(--crit)" });

    // a one-day window reads "previous 1 day", never "1 days"
    await user.click(screen.getByRole("button", { name: "Period: 7 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "1 day" }));
    expect(await screen.findByText(/against the previous 1 day$/)).toBeInTheDocument();
    expect(screen.queryByText(/previous 1 days/)).not.toBeInTheDocument();
  });

  it("each donut centre equals the TOTAL COST card; slices per agent id, Deleted agent, Unknown model; No cost recorded in this period", async () => {
    // two agents with one name stay separate slices
    const twins: AgentPerformance = {
      ...PERF,
      cost_by_agent: [
        { agent_id: "a-1", label: "Reviewer", usd: 3, billed_usd: 3, estimated_usd: 0 },
        { agent_id: "a-2", label: "Reviewer", usd: 2, billed_usd: 2, estimated_usd: 0 },
        ...PERF.cost_by_agent.slice(2),
      ],
    };
    stubApi(byQuery({ "days=30": PERF, "days=7": twins }));
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<AgentPerformanceView />);

    const total = within(await screen.findByRole("article", { name: "TOTAL COST" })).getByText("$8.74");
    expect(total).toBeInTheDocument();
    const byAgent = screen.getByText("By agent").parentElement as HTMLElement;
    const byModel = screen.getByText("By model").parentElement as HTMLElement;
    // the centre of both donuts is the card's figure
    expect(within(byAgent).getByText("$8.74")).toBeInTheDocument();
    expect(within(byModel).getByText("$8.74")).toBeInTheDocument();
    // legend: names and amounts, "est." only where part of the slice was estimated, translated fallbacks
    expect(within(byAgent).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(byAgent).getByText("$5.68")).toBeInTheDocument();
    expect(within(byAgent).getByText("Performance Reviewer · est.")).toBeInTheDocument();
    expect(within(byAgent).getByText("Deleted agent")).toBeInTheDocument();
    expect(within(byAgent).getByText("$0.72")).toBeInTheDocument();
    expect(within(byModel).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(byModel).getByText("$6.10")).toBeInTheDocument();
    expect(within(byModel).getByText("Unknown model · est.")).toBeInTheDocument();
    // the breakdown carries its own provenance and the runs left out
    const section = screen.getByText("Cost breakdown").closest("section") as HTMLElement;
    expect(within(section).getByText("estimated")).toBeInTheDocument();
    expect(within(section).getByText("3 runs without cost")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    await waitFor(() =>
      expect(
        within(screen.getByText("By agent").parentElement as HTMLElement).getAllByText("Reviewer"),
      ).toHaveLength(2),
    );
    unmount();

    // no run has a known cost: "—", never $0.00, and a note in place of the donuts
    nav.set("");
    stubApi(
      byQuery({
        "days=30": {
          ...PERF,
          cost: NO_COST,
          cost_total_usd: null,
          cost_total_prev_usd: null,
          cost_by_agent: [],
          cost_by_model: [],
          cost_unknown_runs: 0,
        },
      }),
    );
    renderWithProviders(<AgentPerformanceView />);
    const cost = await screen.findByRole("article", { name: "TOTAL COST" });
    expect(within(cost).getByText("—")).toBeInTheDocument();
    expect(screen.getAllByText("No cost recorded in this period")).toHaveLength(2);
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("lists every agent with tile, name, disabled badge, runs, avg cost, avg duration, accept rate with denominator and trend arrow, last run with full date on hover and View", async () => {
    stubApi(byQuery({ "days=30": PERF }));
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");

    // semantic table; default order is accept rate descending
    expect(screen.getAllByRole("columnheader")).toHaveLength(7);
    expect(tableOrder()).toEqual(NAMES);

    const security = within(agentRow("Security Reviewer"));
    const cells = within(agentRow("Security Reviewer")).getAllByRole("cell");
    expect(cells[1]).toHaveTextContent("142");
    // costs under $1 keep three decimals in this column, so $0.040 reads next to $0.027
    expect(security.getByText("$0.040")).toBeInTheDocument();
    expect(security.getByText("billed")).toBeInTheDocument();
    expect(security.getByText("6.2s")).toBeInTheDocument();
    expect(security.getByText("78% (39/50)")).toHaveStyle({ color: "var(--ok)" });
    expect(security.getByText("up from 70% in the previous period")).toBeInTheDocument();
    expect(cells[5]).toHaveAttribute("title", new Date("2026-12-20T09:00:00Z").toLocaleString());
    expect(security.getByRole("link", { name: "View Security Reviewer stats" })).toBeInTheDocument();

    const performance = within(agentRow("Performance Reviewer"));
    expect(performance.getByText("64% (16/25)")).toHaveStyle({ color: "var(--ok)" });
    expect(performance.getByText("down from 70% in the previous period")).toBeInTheDocument();
    expect(performance.getByText("est.")).toBeInTheDocument();

    const mentor = within(agentRow("Custom Mentor"));
    expect(mentor.getByText("disabled")).toBeInTheDocument();

    // the deleted agents' runs have no row; a note under the table says so, the caveat names the agents that ran
    expect(
      screen.getByText("Totals include 6 runs of deleted agents and their findings."),
    ).toBeInTheDocument();
    expect(screen.getByText("Accept rates are not directly comparable")).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer: 12 pull requests")).toBeInTheDocument();
    expect(screen.queryByText(/Custom Mentor: /)).not.toBeInTheDocument();
  });

  it("small samples read '<x>% (<a>/<d>) small sample' and have no trend arrow", async () => {
    const small = row({
      agent_id: "a-small",
      name: "Small Sample",
      runs: 4,
      avg_cost_usd: 0.01,
      cost: BILLED(0.04, 4),
      accepted: 0,
      dismissed: 1,
      accept_rate: 0,
      accept_rate_prev: 0.9,
      decided_prev: 9,
      small_sample: true,
      last_run_at: "2026-12-20T09:00:00Z",
    });
    stubApi(byQuery({ "days=30": { ...PERF, agents: [small, PERFORMANCE], runs_total: 91 } }));
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");
    const r = within(agentRow("Small Sample"));
    expect(r.getByText("0% (0/1)")).toHaveStyle({ color: "var(--warn)" });
    expect(r.getByText("small sample")).toBeInTheDocument();
    expect(r.queryByText(/in the previous period/)).not.toBeInTheDocument();
  });

  it("an agent without runs reads No runs in this period with — in every figure column, never $0.00 or 0%", async () => {
    stubApi(byQuery({ "days=30": PERF }));
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");

    const mentor = agentRow("Custom Mentor");
    expect(within(mentor).getByText("No runs in this period")).toBeInTheDocument();
    const cells = within(mentor).getAllByRole("cell");
    // runs, avg cost, avg duration, accept rate, last run
    for (const i of [1, 2, 3, 4, 5]) expect(cells[i]).toHaveTextContent(/^—$/);
    expect(mentor).not.toHaveTextContent("$0.00");
    expect(mentor).not.toHaveTextContent("0%");
    // it has nothing to expand
    expect(within(mentor).queryByRole("button")).not.toBeInTheDocument();
  });

  it("header activation by mouse and keyboard sorts, reverses, sets aria-sort and keeps sort/dir in the URL; default accept rate descending", async () => {
    const calls = stubApi(byQuery({ "days=30": PERF }));
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");

    // default: Accept rate descending, marked and exposed
    expect(header("Accept")).toHaveAttribute("aria-sort", "descending");
    expect(header("Agent")).toHaveAttribute("aria-sort", "none");
    expect(tableOrder()).toEqual(["Security Reviewer", "Performance Reviewer", "Custom Mentor"]);

    // mouse: Agent starts A–Z, a repeat reverses; the agent without runs stays last in both
    await user.click(screen.getByRole("button", { name: "Sort by Agent" }));
    expect(nav.search).toBe("sort=agent&dir=asc");
    expect(header("Agent")).toHaveAttribute("aria-sort", "ascending");
    expect(header("Accept")).toHaveAttribute("aria-sort", "none");
    expect(tableOrder()).toEqual(["Performance Reviewer", "Security Reviewer", "Custom Mentor"]);
    await user.click(screen.getByRole("button", { name: "Sort by Agent" }));
    expect(nav.search).toBe("sort=agent&dir=desc");
    expect(tableOrder()).toEqual(["Security Reviewer", "Performance Reviewer", "Custom Mentor"]);

    // keyboard: Enter on the focused header button
    screen.getByRole("button", { name: "Sort by Avg cost" }).focus();
    await user.keyboard("{Enter}");
    expect(nav.search).toBe("sort=cost&dir=desc");
    expect(tableOrder()).toEqual(["Performance Reviewer", "Security Reviewer", "Custom Mentor"]);
    await user.keyboard("{Enter}");
    expect(nav.search).toBe("sort=cost&dir=asc");
    expect(tableOrder()).toEqual(["Security Reviewer", "Performance Reviewer", "Custom Mentor"]);

    // sorting never asks the API for anything
    expect(calls).toEqual(["GET /agent-performance?days=30"]);
  });

  it("restores sort and dir from the URL and keeps the window when sorting", async () => {
    nav.set("from=2026-12-01&to=2026-12-10&sort=runs&dir=asc");
    stubApi(
      byQuery({
        "from=2026-12-01&to=2026-12-10": {
          ...PERF,
          window: { ...windowOf(30), kind: "custom", preset_days: null },
        },
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");
    expect(header("RUNS")).toHaveAttribute("aria-sort", "ascending");
    expect(tableOrder()).toEqual(["Performance Reviewer", "Security Reviewer", "Custom Mentor"]);
    await user.click(screen.getByRole("button", { name: "Sort by Last run" }));
    expect(nav.search).toBe("from=2026-12-01&to=2026-12-10&sort=last&dir=desc");
  });

  it("click or Enter toggles the last-5-runs line with provenance and local/CI counts without a request", async () => {
    const calls = stubApi(byQuery({ "days=30": PERF }));
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    const security = await screen.findByRole("button", { name: "Security Reviewer" });
    const before = [...calls];

    await user.click(security);
    expect(security).toHaveAttribute("aria-expanded", "true");
    const detail = document.getElementById(security.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(detail).toHaveTextContent("last 5 runs · avg 6.2s · $0.040");
    expect(within(detail).getByText("billed")).toBeInTheDocument();
    expect(within(detail).getByText("100 local · 42 CI")).toBeInTheDocument();
    expect(
      within(detail).getByText("Duration of the last runs in seconds, oldest first: 6.0, 6.2, 6.4, 6.1, 6.3"),
    ).toBeInTheDocument();
    await user.click(security);
    expect(security).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("100 local · 42 CI")).not.toBeInTheDocument();

    // Enter toggles too; an unknown cost stays out of the average, and an estimated run makes it "est."
    screen.getByRole("button", { name: "Performance Reviewer" }).focus();
    await user.keyboard("{Enter}");
    const perf = screen.getByRole("button", { name: "Performance Reviewer" });
    expect(perf).toHaveAttribute("aria-expanded", "true");
    const perfDetail = document.getElementById(perf.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(perfDetail).toHaveTextContent("last 2 runs · avg 7.1s · $0.050");
    expect(within(perfDetail).getByText("est.")).toBeInTheDocument();
    expect(within(perfDetail).getByText("87 local · 0 CI")).toBeInTheDocument();

    expect(calls).toEqual(before);
  });

  it("View carries days or from/to", async () => {
    stubApi(byQuery({ "days=30": PERF, "from=2026-12-01&to=2026-12-10": PERF }));
    const { unmount } = renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByRole("link", { name: "View Security Reviewer stats" })).toHaveAttribute(
      "href",
      "/agents/a-sec?tab=stats&days=30",
    );
    unmount();

    nav.set("from=2026-12-01&to=2026-12-10&sort=agent&dir=asc");
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByRole("link", { name: "View Security Reviewer stats" })).toHaveAttribute(
      "href",
      "/agents/a-sec?tab=stats&from=2026-12-01&to=2026-12-10",
    );
  });

  it("billed, mixed, estimated and source-not-recorded provenance on the cards, column and breakdown; runs without cost", async () => {
    const billed: AgentPerformance = {
      ...PERF,
      cost: {
        ...MIXED_COST,
        billed_usd: 8.74,
        estimated_usd: 0,
        runs_billed: 220,
        runs_estimated: 0,
        runs_source_unrecorded: 0,
        runs_without_cost: 0,
        basis: "billed",
      },
      cost_by_agent: PERF.cost_by_agent.map((c) => ({ ...c, billed_usd: c.usd, estimated_usd: 0 })),
      cost_by_model: PERF.cost_by_model.map((c) => ({ ...c, billed_usd: c.usd, estimated_usd: 0 })),
    };
    const estimated: AgentPerformance = {
      ...PERF,
      cost: {
        ...MIXED_COST,
        billed_usd: 0,
        estimated_usd: 8.74,
        runs_billed: 0,
        runs_estimated: 220,
        runs_source_unrecorded: 4,
        runs_without_cost: 0,
        basis: "estimated",
      },
    };
    stubApi(byQuery({ "days=30": PERF, "days=7": billed, "days=90": estimated }));
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    // mixed: counts as estimated, with both amounts and the runs stored without a source
    let cost = await screen.findByRole("article", { name: "TOTAL COST" });
    expect(within(cost).getByText("estimated")).toBeInTheDocument();
    expect(within(cost).getByText("2 runs · source not recorded")).toBeInTheDocument();
    // the explanation is on hover and focus of the info button
    const info = within(cost).getByRole("button", { name: "About cost provenance" });
    await user.hover(info);
    expect(within(cost).getByRole("tooltip")).toHaveTextContent(
      /does not reconcile it with provider invoices/,
    );

    // all billed: "billed", no split, no runs without cost
    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("article", { name: "TOTAL COST" })).getByText("billed"),
      ).toBeInTheDocument(),
    );
    cost = screen.getByRole("article", { name: "TOTAL COST" });
    expect(within(cost).queryByText(/^billed \$/)).not.toBeInTheDocument();
    expect(within(cost).queryByText(/without cost/)).not.toBeInTheDocument();
    const section = screen.getByText("Cost breakdown").closest("section") as HTMLElement;
    expect(within(section).getByText("billed")).toBeInTheDocument();
    expect(within(section).queryByText(/est\./)).not.toBeInTheDocument();

    // all estimated, some without a source
    await user.click(screen.getByRole("button", { name: "Period: 7 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "90 days" }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("article", { name: "TOTAL COST" })).getByText("4 runs · source not recorded"),
      ).toBeInTheDocument(),
    );
  });

  it("pending request shows skeletons and no figure, also after a window change and during Retry", async () => {
    let release: (r: Response) => void = () => {};
    let failFirst30 = true;
    stubApi((target) => {
      if (target.endsWith("days=7")) return new Promise<Response>((res) => (release = res));
      if (target.endsWith("days=30") && failFirst30) {
        failFirst30 = false;
        return jsonResponse({ error: { message: "stats store down" } }, 500);
      }
      return jsonResponse(PERF);
    });
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    // first load fails; during Retry the figures stay out (status stays "error" while fetching)
    await screen.findByRole("alert");
    expect(screen.queryByText("235")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("article", { name: "TOTAL RUNS" });

    // window change: skeletons, none of the old window's figures
    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    const loading = await screen.findByRole("status", { name: "Loading agent performance" });
    expect(loading).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("235")).not.toBeInTheDocument();
    expect(screen.queryByText("$8.74")).not.toBeInTheDocument();
    expect(loading).not.toHaveTextContent(/\d/);
    // the toolbar stays usable meanwhile
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Period: 7 days" })).toBeEnabled();

    release(jsonResponse({ ...PERF, window_days: 7, window: windowOf(7), runs_total: 12 }));
    expect(await screen.findByText("12")).toBeInTheDocument();
  });

  it("a failed request shows the reason and Retry with the picker and Sync CI usable; Retry sends one GET", async () => {
    let fail = true;
    const calls = stubApi(() =>
      fail ? jsonResponse({ error: { message: "stats store down" } }, 500) : jsonResponse(PERF),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load agent performance. stats store down");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/\d/, { selector: "article *" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Period: 30 days" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sync CI" })).toBeEnabled();

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("article", { name: "TOTAL RUNS" })).toBeInTheDocument();
    expect(calls).toEqual(["GET /agent-performance?days=30", "GET /agent-performance?days=30"]);
  });

  it("agents without runs in the window show the empty state naming the window with Show 90 days or Custom range and no card, table or breakdown", async () => {
    const empty = (days: 1 | 30 | 90): AgentPerformance => ({
      ...PERF,
      window_days: days,
      window: windowOf(days),
      runs_total: 0,
      deleted_agent_runs: 0,
      agents: [MENTOR],
      most_active_agent: null,
      cost: NO_COST,
      cost_total_usd: null,
      cost_total_prev_usd: null,
      cost_by_agent: [],
      cost_by_model: [],
    });
    const calls = stubApi(byQuery({ "days=1": empty(1), "days=90": empty(90) }));
    nav.set("days=1");
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    expect(await screen.findByText(/^No runs in 1 day · Nov 28/)).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Cost breakdown")).not.toBeInTheDocument();

    // one action: a longer range → the URL and the request follow
    await user.click(screen.getByRole("button", { name: "Show 90 days" }));
    expect(nav.search).toBe("days=90");
    expect(await screen.findByRole("button", { name: "Custom range" })).toBeInTheDocument();
    expect(calls).toContain("GET /agent-performance?days=90");

    // already 90 days: the action opens the picker on its custom form
    await user.click(screen.getByRole("button", { name: "Custom range" }));
    expect(await screen.findByLabelText("From")).toBeInTheDocument();
    expect(screen.getByLabelText("To")).toBeInTheDocument();
  });

  it("with no run ever it says no agent has run yet instead of offering a longer period", async () => {
    stubApi(
      byQuery({
        "days=30": { ...PERF, data_since: null, runs_total: 0, deleted_agent_runs: 0, agents: [MENTOR] },
      }),
    );
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByText("No agent has run yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show 90 days" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^No runs in/)).not.toBeInTheDocument();
  });

  it("groups thousands in the totals and the accept rate fraction, and keeps each part of the rate on one line", async () => {
    stubApi(
      byQuery({
        "days=30": {
          ...PERF,
          runs_total: 2596,
          totals: {
            accepted: 1720,
            dismissed: 876,
            undecided: 1203,
            decided: 2596,
            accept_rate: 1720 / 2596,
            small_sample: false,
          },
        },
      }),
    );
    renderWithProviders(<AgentPerformanceView />);

    const runs = await screen.findByRole("article", { name: "TOTAL RUNS" });
    expect(within(runs).getByText("2,596")).toBeInTheDocument();
    const avg = screen.getByRole("article", { name: "AVG ACCEPT RATE" });
    expect(within(avg).getByText("66%")).toHaveStyle({ whiteSpace: "nowrap" });
    expect(within(avg).getByText("(1,720/2,596)")).toHaveStyle({ whiteSpace: "nowrap" });
    expect(within(avg).getByText("based on 2,596 studio findings")).toHaveAttribute(
      "title",
      "1,203 undecided",
    );
  });

  it("no agents shows No agents yet with a link to create one", async () => {
    stubApi(
      byQuery({ "days=30": { ...PERF, agent_count: 0, agents: [], runs_total: 0, deleted_agent_runs: 0 } }),
    );
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByText("No agents yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create an agent" })).toHaveAttribute("href", "/agents");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByText(/^No runs in/)).not.toBeInTheDocument();
  });

  it("load, window change, Retry and top-bar Refresh send only GETs; sort and expand send none", async () => {
    let failNext90 = true;
    const calls = stubApi((target) => {
      if (target.endsWith("days=90") && failNext90) {
        failNext90 = false;
        return jsonResponse({ error: { message: "boom" } }, 500);
      }
      return jsonResponse(PERF);
    });
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");

    await user.click(screen.getByRole("button", { name: "Period: 30 days" })); // window change
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Period: 7 days" })); // → a failing window
    await user.click(screen.getByRole("menuitemradio", { name: "90 days" }));
    await user.click(await screen.findByRole("button", { name: "Retry" })); // Retry
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Refresh" })); // top-bar Refresh
    await waitFor(() => expect(calls.length).toBe(5));

    expect(calls).toEqual([
      "GET /agent-performance?days=30",
      "GET /agent-performance?days=7",
      "GET /agent-performance?days=90",
      "GET /agent-performance?days=90",
      "GET /agent-performance?days=90",
    ]);
    expect(calls.every((c) => c.startsWith("GET "))).toBe(true);

    const settled = [...calls];
    await user.click(screen.getByRole("button", { name: "Sort by Agent" }));
    await user.click(screen.getByRole("button", { name: "Sort by Agent" }));
    await user.click(screen.getByRole("button", { name: "Security Reviewer" }));
    await user.click(screen.getByRole("button", { name: "Security Reviewer" }));
    expect(calls).toEqual(settled);
  });

  it("Sync CI sends one POST then one GET for the current window and keeps figures on failure", async () => {
    let postOk = true;
    const calls = stubApi((target, method) => {
      if (method === "POST") {
        return postOk
          ? jsonResponse(REFRESH_OK)
          : jsonResponse({ error: { code: "boom", message: "No token" } }, 500);
      }
      return jsonResponse(target.includes("days=7") ? { ...PERF, runs_total: 240 } : PERF);
    });
    nav.set("days=7");
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("article", { name: "TOTAL RUNS" });

    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(await screen.findByText("2 new CI runs")).toBeInTheDocument();
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls).toEqual([
      "GET /agent-performance?days=7",
      "POST /ci/refresh",
      "GET /agent-performance?days=7",
    ]);

    // a failure shows inline, leaves the figures and refetches nothing
    postOk = false;
    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(await screen.findByText("Sync CI failed: No token")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "TOTAL RUNS" })).toHaveTextContent("240");
    expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(2);
    expect(calls.filter((c) => c.startsWith("GET"))).toHaveLength(2);
  });

  it("renders the shared window picker and applies a custom range to the URL and the request", async () => {
    const calls = stubApi(
      byQuery({
        "days=30": PERF,
        "from=2026-12-01&to=2026-12-10": {
          ...PERF,
          window: {
            ...windowOf(30),
            kind: "custom",
            preset_days: null,
            from: "2026-12-01",
            to: "2026-12-10",
            ends_now: false,
          },
        },
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);
    await screen.findByRole("table");

    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    for (const name of ["1 day", "7 days", "30 days", "90 days", "Custom range"]) {
      expect(screen.getByRole("menuitemradio", { name })).toBeInTheDocument();
    }
    await user.click(screen.getByRole("menuitemradio", { name: "Custom range" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-10" } });
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(nav.search).toBe("from=2026-12-01&to=2026-12-10");
    expect(await screen.findByRole("button", { name: "Period: Dec 1 – Dec 10" })).toBeInTheDocument();
    expect(calls).toContain("GET /agent-performance?from=2026-12-01&to=2026-12-10");
    // the caption names the custom window
    expect(await screen.findAllByText("Dec 1 – Dec 10")).toHaveLength(2); // caption + picker button
  });
});
