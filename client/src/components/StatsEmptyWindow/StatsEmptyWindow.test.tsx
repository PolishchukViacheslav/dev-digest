import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StatsWindow } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { StatsEmptyWindow } from "./StatsEmptyWindow";

const win = (over: Partial<StatsWindow>): StatsWindow => ({
  kind: "preset",
  preset_days: 30,
  days: 30,
  from: `${new Date().getUTCFullYear()}-03-01`,
  to: `${new Date().getUTCFullYear()}-03-30`,
  start: "",
  end: "",
  ends_now: true,
  previous_start: "",
  series_unit: "day",
  ...over,
});

describe("StatsEmptyWindow", () => {
  it("names the window and offers Show 90 days, or Custom range at 90 days or more", async () => {
    const user = userEvent.setup();
    const onShow90 = vi.fn();
    const onCustomRange = vi.fn();
    const { rerender } = renderWithProviders(
      <StatsEmptyWindow window={win({})} onShow90={onShow90} onCustomRange={onCustomRange} />,
    );
    expect(screen.getByText("No runs in 30 days · Mar 1 – now")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show 90 days" }));
    expect(onShow90).toHaveBeenCalledTimes(1);

    rerender(
      <StatsEmptyWindow
        window={win({ days: 90, preset_days: 90 })}
        onShow90={onShow90}
        onCustomRange={onCustomRange}
      />,
    );
    expect(screen.queryByRole("button", { name: "Show 90 days" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Custom range" }));
    expect(onCustomRange).toHaveBeenCalledTimes(1);
  });

  it("says the agent has not run yet, without a longer-period action, when no run exists at all", () => {
    const { rerender } = renderWithProviders(
      <StatsEmptyWindow window={win({})} neverRan="agent" onShow90={vi.fn()} onCustomRange={vi.fn()} />,
    );
    expect(screen.getByText("This agent has not run yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/longer period/)).not.toBeInTheDocument();

    rerender(<StatsEmptyWindow window={win({})} neverRan="all" onShow90={vi.fn()} onCustomRange={vi.fn()} />);
    expect(screen.getByText("No agent has run yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
