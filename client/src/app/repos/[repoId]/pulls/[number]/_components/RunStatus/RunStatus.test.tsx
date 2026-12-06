import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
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
