import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";

const { useRunEvents } = vi.hoisted(() => ({
  useRunEvents: vi.fn((_runIds: string[]) => ({ events: [], running: false })),
}));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({ useRunEvents }));

import { RunStatus } from "./RunStatus";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("RunStatus (smoke)", () => {
  it("renders nothing when there are no run ids", () => {
    const { container } = renderWithIntl(<RunStatus runIds={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("RunStatus — onDone", () => {
  it("calls onDone once when the stream stops, not again on later parent renders", () => {
    const onDone = vi.fn();
    const ui = () => (
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        {/* a new callback every render, as the PR page passes it */}
        <RunStatus runIds={["r1"]} onDone={() => onDone()} />
      </NextIntlClientProvider>
    );
    useRunEvents.mockReturnValue({ events: [], running: true });
    const { rerender } = render(ui());
    expect(onDone).not.toHaveBeenCalled();

    useRunEvents.mockReturnValue({ events: [], running: false });
    rerender(ui());
    rerender(ui());
    rerender(ui());

    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("RunStatus — multi-agent run link", () => {
  it("links to the multi-agent run while its agent runs are live (AC6), and shows no link for a single run", () => {
    useRunEvents.mockReturnValue({ events: [], running: true });
    const first = renderWithIntl(<RunStatus runIds={["r1", "r2"]} multiRunId="mr 1" />);
    // Expect: the link opens the multi-agent results page for that run (the id is URL-encoded).
    expect(screen.getByRole("link", { name: "Multi-agent run" })).toHaveAttribute("href", "/multi-agent?run=mr%201");
    first.unmount();

    renderWithIntl(<RunStatus runIds={["r1"]} />);
    expect(screen.queryByRole("link", { name: "Multi-agent run" })).not.toBeInTheDocument();
  });
});
