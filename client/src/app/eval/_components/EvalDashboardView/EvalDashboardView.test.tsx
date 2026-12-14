import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { EvalDashboardView } from "./EvalDashboardView";

vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const dash = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("@/lib/hooks/useGetEvalDashboard", () => ({
  useGetEvalDashboard: () => ({ data: dash.value, isLoading: false, isError: false, refetch: vi.fn() }),
}));

const run = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  agent_id: "a1",
  agent_name: "Security Reviewer",
  status: "completed",
  started_at: "2026-05-29T09:14:00Z",
  agent_version: 7,
  metrics: { recall: 0.82, precision: 0.91, citation_pass_rate: 0.95, passed: 17, scored: 20 },
  ...over,
});

describe("EvalDashboardView", () => {
  it("lists every agent with model, latest run, metrics and sparkline, plus recent runs; links to the agent page; empty agent has no values", () => {
    dash.value = {
      agents: [
        {
          id: "a1",
          name: "Security Reviewer",
          model: "gpt-4.1",
          enabled: true,
          cases: 20,
          latest: run(),
          trend: [
            { run_id: "x", started_at: "", recall: 0.7, precision: 0.8, citation_pass_rate: 0.9 },
            { run_id: "r1", started_at: "", recall: 0.82, precision: 0.91, citation_pass_rate: 0.95 },
          ],
        },
        { id: "a2", name: "Custom Mentor", model: "gpt-4o-mini", enabled: true, cases: 0, latest: null, trend: [] },
      ],
      recent_runs: [run()],
    };
    const { container } = renderWithProviders(<EvalDashboardView />);

    const link = screen.getByRole("link", { name: "Open Security Reviewer" });
    expect(link).toHaveAttribute("href", "/eval/agents/a1");
    const card = link.closest("li") as HTMLElement;
    expect(within(card).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(card).getByText(/Last run v7 · .* · 17\/20 pass/)).toBeInTheDocument();
    expect(within(card).getByText("82%")).toBeInTheDocument();
    expect(within(card).getByText("91%")).toBeInTheDocument();
    expect(within(card).getByText("95%")).toBeInTheDocument();
    expect(card.querySelector("svg")).not.toBeNull();

    const table = screen.getByRole("table");
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("v7")).toBeInTheDocument();

    const empty = screen.getByRole("link", { name: "Open Custom Mentor" }).closest("li") as HTMLElement;
    expect(within(empty).getByText(/No run yet/)).toBeInTheDocument();
    expect(within(empty).getAllByText("—")).toHaveLength(3);
    expect(empty.textContent).not.toContain("%");
    expect(container).toBeTruthy();
  });
});
