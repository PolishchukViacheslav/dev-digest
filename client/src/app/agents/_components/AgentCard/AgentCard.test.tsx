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

/** GET /agent-performance?days=30 with the given agent rows (the cards read the last 30 days). */
function stubPerformance(agents: AgentStatsRow[]) {
  const body: Partial<AgentPerformance> = { window_days: 30, agents };
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith("/agent-performance?days=30")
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

describe("AgentCard — CI-AC35 stats line", () => {
  it("shows '<n> runs · <x>% accept · $<avg> avg' with the denominator; green at ≥ 60 %, amber below; nothing without runs", async () => {
    stubPerformance([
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
      row({ agent_id: "ag3", name: "Idle Agent", runs: 0 }),
    ]);
    renderWithProviders(
      <>
        <AgentCard ag={AGENT} />
        <AgentCard ag={{ ...AGENT, id: "ag2", name: "Custom Mentor" }} />
        <AgentCard ag={{ ...AGENT, id: "ag3", name: "Idle Agent" }} />
      </>,
    );

    // 39 / 50 = 78 % → green, with the CI-AC26 denominator under the line
    const good = await screen.findByText("78% accept");
    expect(good).toHaveStyle({ color: "var(--ok)" });
    expect(good.parentElement).toHaveTextContent("142 runs · 78% accept · $0.04 avg");
    expect(screen.getByText("39/50 triaged in studio · 12 untriaged")).toBeInTheDocument();

    // 7 / 17 = 41 % → amber
    const low = screen.getByText("41% accept");
    expect(low).toHaveStyle({ color: "var(--warn)" });
    expect(low.parentElement).toHaveTextContent("24 runs · 41% accept · $0.03 avg");

    // no runs in the last 30 days → no stats line at all
    expect(screen.getAllByText(/ runs · /)).toHaveLength(2);
  });
});
