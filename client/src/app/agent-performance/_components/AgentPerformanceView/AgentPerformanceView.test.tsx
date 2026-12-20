import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentPerformance, AgentStatsRow } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { AgentPerformanceView } from "./AgentPerformanceView";

vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
}));

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const recentRun = (duration_ms: number, cost_usd: number | null) => ({
  ran_at: "2026-12-19T10:00:00Z",
  duration_ms,
  cost_usd,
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
  accepted: 0,
  dismissed: 0,
  pending: 0,
  accept_rate: null,
  accept_rate_prev: null,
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
  accepted: 39,
  dismissed: 11,
  pending: 12,
  accept_rate: 0.78,
  accept_rate_prev: 0.7,
  task_count: 12,
  last_run_at: "2026-12-20T09:00:00Z",
  // newest first, as served
  recent: [
    recentRun(6300, 0.04),
    recentRun(6100, 0.04),
    recentRun(6400, 0.04),
    recentRun(6200, 0.04),
    recentRun(6000, 0.04),
  ],
});
const PERFORMANCE = row({
  agent_id: "a-perf",
  name: "Performance Reviewer",
  runs: 87,
  runs_local: 87,
  avg_cost_usd: 0.05,
  avg_duration_ms: 7100,
  accepted: 16,
  dismissed: 9,
  pending: 3,
  accept_rate: 0.64,
  accept_rate_prev: 0.7,
  task_count: 8,
  last_run_at: "2026-12-20T08:00:00Z",
  recent: [recentRun(7000, 0.05), recentRun(7200, null)],
});
const MENTOR = row({ agent_id: "a-mentor", name: "Custom Mentor", enabled: false });

const PERF: AgentPerformance = {
  window_days: 30,
  agents: [SECURITY, PERFORMANCE, MENTOR],
  comparable: false,
  shared_task_count: 5,
  runs_total: 229,
  cost_total_usd: 8.74,
  cost_total_prev_usd: 9.94,
  accept_rate_avg: 0.73,
  most_active_agent: { agent_id: "a-sec", name: "Security Reviewer", runs: 142, accept_rate: 0.78 },
  cost_by_agent: [
    { label: "Security Reviewer", usd: 5.68 },
    { label: "Performance Reviewer", usd: 2.34 },
    { label: "Deleted agent", usd: 0.72 },
  ],
  cost_by_model: [
    { label: "gpt-4.1", usd: 6.1 },
    { label: "Unknown model", usd: 0.2 },
  ],
  cost_unknown_runs: 3,
  runs_by_day: [
    { label: "2026-12-18", value: 6 },
    { label: "2026-12-19", value: 9 },
    { label: "2026-12-20", value: 7 },
  ],
};

/** GET /agent-performance answers per `?days=`; the first `failures` calls fail with a 500. */
function stubApi(byDays: Record<number, AgentPerformance>, failures = 0) {
  let calls = 0;
  const fetchMock = vi.fn(async (url: string) => {
    const m = /\/agent-performance\?days=(\d+)$/.exec(url);
    const body = m ? byDays[Number(m[1])] : undefined;
    if (!body) return jsonResponse({ error: { message: "not found" } }, 404);
    calls++;
    return calls <= failures
      ? jsonResponse({ error: { message: "stats store down" } }, 500)
      : jsonResponse(body);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const agentRow = (name: string) => screen.getByRole("button", { name }).closest("li") as HTMLElement;

describe("AgentPerformanceView", () => {
  it("compares agents over 30 days: summary cards, caveat, rows by accept rate, View links and the cost breakdown", async () => {
    const fetchMock = stubApi({ 30: PERF });
    renderWithProviders(<AgentPerformanceView />);

    // CI-AC30: header, design subtitle and the period selector on its default
    expect(screen.getByRole("heading", { name: "Agent Performance" })).toBeInTheDocument();
    expect(
      screen.getByText("Which agents earn their keep — accept rate is the quality signal"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Period: 30 days" })).toHaveTextContent("30 days");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/agent-performance\?days=30$/),
      expect.anything(),
    );

    // CI-AC30: TOTAL RUNS with a sparkline (text equivalent), TOTAL COST lower than before → green (Q25)
    const runs = await screen.findByRole("article", { name: "TOTAL RUNS (30D)" });
    expect(within(runs).getByText("229")).toBeInTheDocument();
    expect(
      within(runs).getByText("Runs per day over the last 30 days, oldest first: 6, 9, 7"),
    ).toBeInTheDocument();
    const cost = screen.getByRole("article", { name: "TOTAL COST (30D)" });
    expect(within(cost).getByText("$8.74")).toBeInTheDocument();
    expect(within(cost).getByText("-$1.20")).toHaveStyle({ color: "var(--ok)" });

    // CI-AC26/30: AVG ACCEPT RATE pooled over the agents (55 of 75 triaged) with its denominator
    const avg = screen.getByRole("article", { name: "AVG ACCEPT RATE" });
    expect(avg).toHaveTextContent("73%");
    expect(within(avg).getByText("55/75 triaged in studio · 15 untriaged")).toBeInTheDocument();

    // CI-AC30: MOST-ACTIVE AGENT "<n> runs · <x>% accept"
    const most = screen.getByRole("article", { name: "MOST-ACTIVE AGENT" });
    expect(within(most).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(most).getByText("78% accept").parentElement).toHaveTextContent("142 runs · 78% accept");

    // CI-AC33: agents reviewed different PRs → caveat with per-agent and shared task counts (agents that ran only)
    expect(screen.getByText("Accept rates are not directly comparable")).toBeInTheDocument();
    expect(screen.getByText(/5 were reviewed by all of them/)).toBeInTheDocument();
    expect(screen.getByText("Security Reviewer: 12 pull requests")).toBeInTheDocument();
    expect(screen.getByText("Performance Reviewer: 8 pull requests")).toBeInTheDocument();
    expect(screen.queryByText(/Custom Mentor: /)).not.toBeInTheDocument();

    // CI-AC30: one row per agent, accept rate descending, with denominator and trend against the previous period
    const security = agentRow("Security Reviewer");
    const table = security.parentElement as HTMLElement;
    const names = within(table)
      .getAllByRole("button", { expanded: false })
      .map((b) => b.textContent);
    expect(names).toEqual(["Security Reviewer", "Performance Reviewer", "Custom Mentor"]);
    expect(within(security).getByText("142")).toBeInTheDocument();
    expect(within(security).getByText("$0.04")).toBeInTheDocument();
    expect(within(security).getByText("6.2s")).toBeInTheDocument();
    expect(within(security).getByText("78%")).toHaveStyle({ color: "var(--ok)" });
    expect(within(security).getByText("39/50 triaged in studio · 12 untriaged")).toBeInTheDocument();
    expect(within(security).getByText("up from 70% in the previous period")).toBeInTheDocument();
    const performance = agentRow("Performance Reviewer");
    expect(within(performance).getByText("64%")).toHaveStyle({ color: "var(--ok)" });
    expect(within(performance).getByText("down from 70% in the previous period")).toBeInTheDocument();
    const mentor = agentRow("Custom Mentor");
    expect(within(mentor).getByText("no triaged findings · 0 untriaged")).toBeInTheDocument();
    expect(within(mentor).getByText("disabled")).toBeInTheDocument();
    // "View" opens that agent's Stats tab
    expect(screen.getByRole("link", { name: "View Security Reviewer stats" })).toHaveAttribute(
      "href",
      "/agents/a-sec?tab=stats",
    );

    // CI-AC32: cost by agent (incl. the deleted agent's slice) and by model, unknown costs only in a note
    expect(screen.getByText("Cost breakdown")).toBeInTheDocument();
    const byAgent = screen.getByText("By agent").parentElement as HTMLElement;
    expect(within(byAgent).getByText("$5.68")).toBeInTheDocument();
    expect(within(byAgent).getByText("Deleted agent")).toBeInTheDocument();
    expect(within(byAgent).getByText("$0.72")).toBeInTheDocument();
    const byModel = screen.getByText("By model").parentElement as HTMLElement;
    expect(within(byModel).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(byModel).getByText("$6.10")).toBeInTheDocument();
    expect(within(byModel).getByText("Unknown model")).toBeInTheDocument();
    expect(screen.getByText("3 runs of unknown cost, not counted as $0")).toBeInTheDocument();
  });

  it("toggles a row's last-runs line by click and by Enter, and switches the period through the URL", async () => {
    stubApi({ 30: PERF });
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    // CI-AC31: a click on the row toggles "last 5 runs · avg 6.2s · $0.04" and the local / CI split
    const security = await screen.findByRole("button", { name: "Security Reviewer" });
    await user.click(security);
    expect(security).toHaveAttribute("aria-expanded", "true");
    const detail = document.getElementById(security.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(detail).toHaveTextContent("last 5 runs · avg 6.2s · $0.04");
    expect(within(detail).getByText("100 local · 42 CI")).toBeInTheDocument();
    // the sparkline's text equivalent lists the durations oldest first
    expect(
      within(detail).getByText("Duration of the last runs in seconds, oldest first: 6.0, 6.2, 6.4, 6.1, 6.3"),
    ).toBeInTheDocument();
    await user.click(security);
    expect(security).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("100 local · 42 CI")).not.toBeInTheDocument();

    // CI-AC31: Enter on a row toggles it too; an unknown cost stays out of the average
    screen.getByRole("button", { name: "Performance Reviewer" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Performance Reviewer" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText(/last 2 runs/).closest("div")).toHaveTextContent(
      "last 2 runs · avg 7.1s · $0.05",
    );

    // CI-AC30 / Q14: choosing 7 days writes ?days=7 (the view reads the period from the URL)
    await user.click(screen.getByRole("button", { name: "Period: 30 days" }));
    await user.click(screen.getByRole("menuitem", { name: "7 days" }));
    expect(nav.replace).toHaveBeenCalledWith("/agent-performance?days=7", { scroll: false });
  });

  it("reads ?days=7, hides the caveat when agents are comparable, and shows the empty state for a period without runs", async () => {
    nav.search = "days=7";
    const comparable: AgentPerformance = {
      ...PERF,
      window_days: 7,
      agents: [SECURITY],
      comparable: true,
      cost_by_agent: [],
      cost_by_model: [],
      cost_unknown_runs: 0,
    };
    stubApi({ 7: comparable });
    const { unmount } = renderWithProviders(<AgentPerformanceView />);

    // the period comes from the URL; one agent → no comparability caveat (edge case "Only one agent has runs")
    expect(await screen.findByRole("article", { name: "TOTAL RUNS (7D)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Period: 7 days" })).toBeInTheDocument();
    expect(screen.queryByText("Accept rates are not directly comparable")).not.toBeInTheDocument();
    expect(screen.getAllByText("No cost recorded in this period.")).toHaveLength(2);
    unmount();

    nav.search = "days=90";
    stubApi({ 90: { ...PERF, window_days: 90, runs_total: 0, agents: [MENTOR], most_active_agent: null } });
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByText("No agent runs yet")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("shows an error with Retry, and the page after a retry", async () => {
    stubApi({ 30: PERF }, 1);
    const user = userEvent.setup();
    renderWithProviders(<AgentPerformanceView />);

    // NFR Resilience: the kit ErrorState with Retry
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load agent performance.");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("article", { name: "TOTAL RUNS (30D)" })).toBeInTheDocument();
  });
});
