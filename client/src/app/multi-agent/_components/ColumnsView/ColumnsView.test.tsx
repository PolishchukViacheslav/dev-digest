import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { makeColumn, makeRun } from "../../fixtures";
import { ColumnsView } from "./ColumnsView";

describe("ColumnsView", () => {
  it("shows one column per agent with status, time and cost, mini-cards and footer, and View trace opens that agent run", async () => {
    const onTrace = vi.fn();
    const run = makeRun();
    run.columns.push(
      makeColumn("r3", "a3", "Perf", {
        status: "failed",
        error: "429 rate limited",
        score: null,
        duration_ms: null,
        cost_usd: null,
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <ColumnsView columns={run.columns} agentOrder={["a1", "a2", "a3"]} onTrace={onTrace} />,
    );

    const security = screen.getByRole("region", { name: "Security" });
    // Expect: status word, "{s}s · ${c}", the mini-card and the count in the footer.
    expect(within(security).getByText("done")).toBeInTheDocument();
    expect(within(security).getByText("8.2s · $0.06000")).toBeInTheDocument();
    expect(within(security).getByText("SQL injection")).toBeInTheDocument();
    expect(within(security).getByText("src/db.ts:12")).toBeInTheDocument();
    expect(within(security).getByText("1 finding")).toBeInTheDocument();

    // Expect: a failed agent shows its error and an unknown time and cost as "—".
    const perf = screen.getByRole("region", { name: "Perf" });
    expect(within(perf).getByText("failed")).toBeInTheDocument();
    expect(within(perf).getByText("429 rate limited")).toBeInTheDocument();
    expect(within(perf).getByText("— · —")).toBeInTheDocument();

    await user.click(
      within(screen.getByRole("region", { name: "Style" })).getByRole("button", { name: "View trace" }),
    );
    expect(onTrace).toHaveBeenCalledWith("r2");
  });
});
