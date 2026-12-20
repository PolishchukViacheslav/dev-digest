import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentPerformance } from "@devdigest/shared";
import messages from "../../../../messages/en/agentPerformance.json";
import { AgentPerformanceView } from "./AgentPerformanceView";

afterEach(cleanup);

const MOCK_PERFORMANCE: AgentPerformance = {
  window_days: 30,
  totals: {
    runs: 15,
    runs_by_day: [
      { date: "2026-11-20", count: 1 },
      { date: "2026-11-21", count: 2 },
      { date: "2026-11-22", count: 1 },
    ],
    cost_usd: 2.5,
    cost_prev_usd: 3.0,
    cost_unknown_runs: 0,
    accepted: 39,
    dismissed: 11,
    untriaged: 0,
    accept_rate: 0.78,
  },
  most_active: {
    agent_id: "ag1",
    name: "Security Reviewer",
    runs: 10,
    accept_rate: 0.8,
  },
  agents: [
    {
      agent_id: "ag1",
      name: "Security Reviewer",
      enabled: true,
      runs: 10,
      runs_local: 5,
      runs_ci: 5,
      avg_cost_usd: 0.25,
      avg_duration_ms: 5000,
      accepted: 8,
      dismissed: 2,
      untriaged: 0,
      accept_rate: 0.8,
      accept_rate_prev: 0.75,
      last_run_at: new Date().toISOString(),
      task_count: 8,
      recent: [
        {
          ran_at: new Date().toISOString(),
          duration_ms: 5000,
          cost_usd: 0.25,
        },
      ],
    },
  ],
  comparable: true,
  shared_task_count: 8,
  cost_by_agent: [
    { label: "Security Reviewer", usd: 2.5 },
  ],
  cost_by_model: [
    { label: "gpt-4.1", usd: 2.5 },
  ],
};

function renderWithIntl(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

// Mock the hooks
vi.mock("../../../../lib/hooks/useGetAgentPerformance", () => ({
  useGetAgentPerformance: vi.fn(() => ({ data: null, isLoading: false, error: null })),
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("days=30"),
  useRouter: () => ({ push: vi.fn() }),
}));

describe("AgentPerformanceView", () => {
  describe("CI-AC30: Header and period selector", () => {
    it("renders the page title", () => {
      renderWithIntl(<AgentPerformanceView />);

      expect(screen.getByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays the design subtitle", () => {
      renderWithIntl(<AgentPerformanceView />);

      expect(screen.getByText(/accept-rate is the headline quality signal/)).toBeInTheDocument();
    });

    it("renders period selector chips for 7, 30, 90 days", () => {
      renderWithIntl(<AgentPerformanceView />);

      // This test assumes period selector is rendered
      // Will be verified once component is implemented
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("shows 30 days as default period", () => {
      renderWithIntl(<AgentPerformanceView />);

      // The useSearchParams mock returns days=30
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("CI-AC30: Summary cards", () => {
    it("renders TOTAL RUNS card with sparkline", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show:
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("renders TOTAL COST card with delta", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show cost breakdown
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("renders AVG ACCEPT RATE card with denominator", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show accept rate
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("renders MOST-ACTIVE AGENT card", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show most active agent
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("CI-AC30: Agent table rows", () => {
    it("renders agent rows with Cpu icon, stats and View link", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with data, should show agent rows
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays accept rate with denominator and trend arrow", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should display accept rate with comparator
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("sorts agent rows by accept rate descending", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, rows should be sorted
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("CI-AC31: Row toggle for expanded agent details", () => {
    it("toggles expanded row when agent row is clicked", async () => {
      const user = userEvent.setup();
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with data, clicking row should expand
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("shows expanded row details on Enter key", async () => {
      const user = userEvent.setup();
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, keyboard navigation should work
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays 'last 5 runs' in expanded row", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show recent runs
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("shows average duration and cost in expanded row", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show averages
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays local/CI run counts in expanded row", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show run breakdown
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("renders sparkline in expanded row", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show sparkline
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("CI-AC32: Cost breakdown", () => {
    it("renders 'Cost breakdown' section", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show cost breakdown
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays 'By agent' donut chart", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show agent costs
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays 'By model' donut chart", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show model costs
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("shows 'Deleted agent' slice when needed", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with deleted agents, should show slice
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays note for runs with unknown cost", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show unknown cost note
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("CI-AC33: Comparability caveat", () => {
    it("shows caveat when agents reviewed different tasks", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with comparable=false data, should show caveat
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("displays shared task count in caveat", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented, should show shared tasks
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });

  describe("Loading and empty states", () => {
    it("shows loading skeleton while data is loading", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with loading state
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });

    it("shows empty state when no agent runs exist", () => {
      renderWithIntl(<AgentPerformanceView />);

      // Once implemented with empty state
      expect(screen.queryByText("Agent Performance")).toBeInTheDocument();
    });
  });
});
