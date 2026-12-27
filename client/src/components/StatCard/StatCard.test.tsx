import { describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { StatCard } from "./StatCard";

describe("StatCard", () => {
  it("shows the provenance badge and Not enough history to compare", () => {
    renderWithProviders(
      <>
        <StatCard
          label="TOTAL COST"
          value="$8.74"
          badge={<span>billed</span>}
          deltaUnavailable="Not enough history to compare"
        />
        <StatCard
          label="AVG COST"
          value="$0.04"
          delta={{ text: "-$0.01", color: "var(--ok)", description: "-$0.01 against the previous 30 days" }}
          deltaUnavailable="Not enough history to compare"
        />
      </>,
    );

    const card = screen.getByRole("article", { name: "TOTAL COST" });
    // the badge sits beside the figure, and a muted dash stands in for the change with its reason on hover
    expect(card).toHaveTextContent("$8.74");
    expect(card).toHaveTextContent("billed");
    expect(card.querySelector("[title]")).toHaveAttribute("title", "Not enough history to compare");
    expect(card.querySelector("[title]")).toHaveTextContent("—");
    // and for screen readers
    expect(screen.getAllByText("Not enough history to compare")).toHaveLength(1);

    // a real change wins over the reason
    const other = screen.getByRole("article", { name: "AVG COST" });
    expect(other).toHaveTextContent("-$0.01");
    expect(other).not.toHaveTextContent("Not enough history");
  });

  it("draws its sparkline as wide as the card (less room for the end dot) and follows a resize", () => {
    let notify: (width: number) => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: (entries: Array<{ contentRect: { width: number } }>) => void) {
          notify = (width) => cb([{ contentRect: { width } }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const { container } = renderWithProviders(
      <StatCard
        label="TOTAL RUNS"
        value="235"
        spark={{ data: [1, 3, 2], description: "Runs per day: 1, 3, 2" }}
      />,
    );
    const svg = () => container.querySelector("svg");

    act(() => notify(200));
    expect(svg()).toHaveAttribute("width", "196");
    // a narrower card: the line shrinks with it, never wider than the card
    act(() => notify(120));
    expect(svg()).toHaveAttribute("width", "116");
    vi.unstubAllGlobals();
  });
});
