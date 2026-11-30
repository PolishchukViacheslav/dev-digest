import { describe, it, expect, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { eventSource, runEvent } from "@/test/fakeEventSource";
import { renderWithProviders } from "@/test/utils";
import { RunStatus } from "./RunStatus";

describe("RunStatus (smoke)", () => {
  it("renders nothing when there are no run ids", () => {
    renderWithProviders(
      <div data-testid="slot">
        <RunStatus runIds={[]} />
      </div>,
    );
    expect(screen.getByTestId("slot")).toBeEmptyDOMElement();
  });

  it("streams the run's log lines", () => {
    renderWithProviders(<RunStatus runIds={["r1"]} />);
    act(() => eventSource().send(runEvent("r1", 1, "info", "Reviewing src/config.ts")));
    expect(screen.getByText("Reviewing src/config.ts")).toBeInTheDocument();
  });
});

describe("RunStatus — onDone", () => {
  it("calls onDone once when the stream stops, not again on later parent renders", () => {
    const onDone = vi.fn();
    // a new callback every render, as the PR page passes it
    const ui = () => <RunStatus runIds={["r1"]} onDone={() => onDone()} />;
    const { rerender } = renderWithProviders(ui());
    expect(onDone).not.toHaveBeenCalled();

    // The server closes the stream when the run completes.
    act(() => eventSource().drop());
    rerender(ui());
    rerender(ui());
    rerender(ui());

    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
