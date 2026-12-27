import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { AcceptRate } from "./AcceptRate";
import { AcceptRateBasedOn } from "./AcceptRateBasedOn";

describe("AcceptRate (APD-AC12)", () => {
  it("shows <x>% (<accepted>/<decided>), green at >= 60 % and amber below, — at 0 decided, small sample at 4 decided and none at 5", () => {
    renderWithProviders(
      <>
        <AcceptRate accepted={39} dismissed={11} />
        <AcceptRate accepted={59} dismissed={41} />
        <AcceptRate accepted={3} dismissed={2} />
        <AcceptRate accepted={0} dismissed={0} />
        <AcceptRate accepted={3} dismissed={1} trailing={<span>trend</span>} />
      </>,
    );

    // 39 of 50 decided = 78 %, a good rate → green
    expect(screen.getByText("78% (39/50)")).toHaveStyle({ color: "var(--ok)" });
    // 59 % is below the threshold → amber
    expect(screen.getByText("59% (59/100)")).toHaveStyle({ color: "var(--warn)" });
    // 3 of 5 = 60 % is on the threshold → green, and 5 decided is not a small sample
    expect(screen.getByText("60% (3/5)")).toHaveStyle({ color: "var(--ok)" });
    // nothing decided: a dash, never 0 %
    expect(screen.getByText("—")).toBeInTheDocument();
    // 4 decided → 75 % with the marker as text, next to the trailing slot; only that one is marked
    expect(screen.getByText("75% (3/4)")).toHaveStyle({ color: "var(--ok)" });
    expect(screen.getAllByText("small sample")).toHaveLength(1);
    expect(screen.getByText("trend")).toBeInTheDocument();
  });

  it("says how many studio findings the rate rests on and keeps the undecided count in the title and for screen readers", () => {
    renderWithProviders(<AcceptRateBasedOn decided={50} undecided={12} />);

    const line = screen.getByText(/based on 50 studio findings/);
    expect(line).toHaveAttribute("title", "12 undecided");
    expect(line).toHaveTextContent("based on 50 studio findings · 12 undecided");
  });

  it("in large mode keeps the percentage as the figure and shows the fraction as smaller muted text, thousands grouped, never broken", () => {
    renderWithProviders(<AcceptRate large accepted={1720} dismissed={876} />);

    expect(screen.getByText("66%")).toHaveStyle({ color: "var(--ok)", whiteSpace: "nowrap" });
    // 1,720 of 2,596 decided
    expect(screen.getByText("(1,720/2,596)")).toHaveStyle({
      color: "var(--text-muted)",
      whiteSpace: "nowrap",
    });
  });
});
