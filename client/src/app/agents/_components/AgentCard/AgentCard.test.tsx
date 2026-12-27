import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { Agent, AgentPerformance, AgentStatsRow } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { AgentCard } from "./AgentCard";

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

const row = (over: Partial<AgentStatsRow>): AgentStatsRow => ({
  agent_id: "ag1",
  name: "Security Reviewer",
  enabled: true,
  runs: 0,
  runs_local: 0,
  runs_ci: 0,
  avg_cost_usd: null,
  avg_duration_ms: null,
  cost: {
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
  },
  accepted: 0,
  dismissed: 0,
  pending: 0,
  accept_rate: null,
  accept_rate_prev: null,
  decided_prev: 0,
  small_sample: false,
  cost_usd_prev: null,
  task_count: 0,
  last_run_at: null,
  recent: [],
  ...over,
});

/** GET /agent-performance?days=30 with the given agent rows (the cards read the last 30 days). */
function stubPerformance(agents: AgentStatsRow[]) {
  const body: Partial<AgentPerformance> = { window_days: 30, agents };
  const fetchMock = vi.fn(async (url: string) =>
    url.includes("/agent-performance?days=30")
      ? jsonResponse(body)
      : jsonResponse({ error: { message: "not found" } }, 404),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  stubPerformance([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AgentCard", () => {
  it("renders the agent name, model chip and skill count, with a placeholder for an empty description", () => {
    renderWithProviders(
      <>
        <AgentCard ag={AGENT} skillCount={3} />
        <AgentCard ag={{ ...AGENT, id: "ag2", description: "" }} />
      </>,
    );
    expect(screen.getAllByText("Security Reviewer")).toHaveLength(2);
    expect(screen.getAllByText("gpt-4.1")).toHaveLength(2);
    expect(screen.getByText("3 skills")).toBeInTheDocument();
    expect(screen.getByText("No description")).toBeInTheDocument();
  });

  it("links the agent name to its editor and names the enabled switch", () => {
    renderWithProviders(<AgentCard ag={AGENT} href="/agents/ag1?tab=config" active onToggle={() => {}} />);
    const link = screen.getByRole("link", { name: "Security Reviewer" });
    expect(link).toHaveAttribute("href", "/agents/ag1?tab=config");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("switch", { name: "Security Reviewer enabled" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Delete agent" })).toBeInTheDocument();
  });
});

describe("AgentCard — stats line (APD-AC12, 30 days)", () => {
  it("the card line uses the shared accept-rate display over 30 days: '<n> runs · <x>% (<accepted>/<decided>) · $<avg> avg', green at >= 60 %, amber below, small sample at 4 decided, nothing without runs", async () => {
    const fetchMock = stubPerformance([
      row({
        agent_id: "ag1",
        runs: 142,
        avg_cost_usd: 0.04,
        accepted: 39,
        dismissed: 11,
        pending: 12,
        accept_rate: 0.78,
      }),
      row({
        agent_id: "ag2",
        name: "Custom Mentor",
        runs: 24,
        avg_cost_usd: 0.03,
        accepted: 7,
        dismissed: 10,
        accept_rate: 0.41,
      }),
      row({
        agent_id: "ag4",
        name: "New Agent",
        runs: 3,
        accepted: 3,
        dismissed: 1,
        accept_rate: 0.75,
        small_sample: true,
      }),
      row({ agent_id: "ag3", name: "Idle Agent", runs: 0 }),
    ]);
    renderWithProviders(
      <>
        <AgentCard ag={AGENT} />
        <AgentCard ag={{ ...AGENT, id: "ag2", name: "Custom Mentor" }} />
        <AgentCard ag={{ ...AGENT, id: "ag4", name: "New Agent" }} />
        <AgentCard ag={{ ...AGENT, id: "ag3", name: "Idle Agent" }} />
      </>,
    );

    // 39 / 50 = 78 % → green, with the decided count in the figure
    const good = await screen.findByText("78% (39/50)");
    expect(good).toHaveStyle({ color: "var(--ok)" });
    expect(good.closest("div")).toHaveTextContent("142 runs · 78% (39/50) · $0.04 avg");

    // 7 / 17 = 41 % → amber
    const low = screen.getByText("41% (7/17)");
    expect(low).toHaveStyle({ color: "var(--warn)" });
    expect(low.closest("div")).toHaveTextContent("24 runs · 41% (7/17) · $0.03 avg");

    // 4 decided → marked as a small sample, in text
    expect(screen.getByText("75% (3/4)").closest("div")).toHaveTextContent("small sample");
    expect(screen.getAllByText("small sample")).toHaveLength(1);

    // no runs in the last 30 days → no stats line at all
    expect(screen.getAllByText(/ runs? · /)).toHaveLength(3);
    // one shared request, the last 30 days
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("/agent-performance?days=30"))).toBe(
      true,
    );
  });
});
