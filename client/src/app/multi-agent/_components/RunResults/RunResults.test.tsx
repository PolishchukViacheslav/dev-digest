import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { MultiAgentRun } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { makeColumn, makeRun } from "../../fixtures";
import { RunResults } from "./RunResults";

/** Fake API: the PR's persisted reviews are empty. */
function mockApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      if (path === "/pulls/pr1/reviews") return jsonResponse([]);
      return jsonResponse({}, 404);
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

const renderRun = (run: MultiAgentRun) =>
  renderWithProviders(
    <RunResults
      run={run}
      recent={[]}
      agentOrder={["a1", "a2", "a3"]}
      view="columns"
      traceRunId={null}
      onView={vi.fn()}
      onConfigure={vi.fn()}
      onStartNew={vi.fn()}
      onSelectRun={vi.fn()}
      onTrace={vi.fn()}
    />,
  );

describe("RunResults cost (MAR-AC23)", () => {
  it("shows a partial total as '≥ $known' with a tooltip naming the agents of unknown cost", async () => {
    mockApi();
    const partial = makeRun({
      agent_count: 3,
      total_cost_usd: 0.06,
      cost_complete: false,
      columns: [
        makeColumn("r1", "a1", "Security", { cost_usd: 0.06 }),
        makeColumn("r2", "a2", "Style", { cost_usd: null, status: "failed", error: "429 Too Many Requests" }),
        makeColumn("r3", "a3", "Perf", { cost_usd: null }),
      ],
      conflicts: [],
    });
    renderRun(partial);

    // Expect: the meta row's total is the known sum marked as a lower bound, never "$0.06" alone
    const total = await screen.findByText("≥ $0.06");
    // Expect: its tooltip names exactly the agents whose cost is unknown
    expect(total).toHaveAttribute(
      "title",
      "Cost of some agents is unknown, so this total is a lower bound. Unknown: Style, Perf.",
    );
    // Expect: each column shows its own recorded cost, "—" where it is unknown
    expect(
      within(screen.getByRole("region", { name: "Security" })).getByText("8.2s · $0.06"),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Perf" })).getByText("8.2s · —")).toBeInTheDocument();
  });

  it("shows '—' when no agent cost is known", async () => {
    mockApi();
    renderRun(makeRun({ total_cost_usd: null, cost_complete: false, conflicts: [] }));
    // Expect: with no known cost the total reads "—", with no lower-bound mark
    expect(await screen.findByText(/2 agents · parallel fan-out · 9\.1s total · —$/)).toBeInTheDocument();
    expect(screen.queryByText(/≥/)).not.toBeInTheDocument();
  });
});
