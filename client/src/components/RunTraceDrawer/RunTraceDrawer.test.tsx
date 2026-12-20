import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../messages/en/runs.json";

// Mock the trace hooks so the drawer renders without a query client / SSE.
const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, findings: 2, grounding: "2/2 passed", cost_usd: 0.014 },
  prompt_assembly: { system: "You are a reviewer.", skills: "### skill", memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

const { useRunTrace, useRunEvents, useCancelRun, cancelMutate, refetchTrace } = vi.hoisted(() => {
  const refetchTrace = vi.fn();
  const cancelMutate = vi.fn();
  return {
    refetchTrace,
    cancelMutate,
    useCancelRun: vi.fn(() => ({ mutate: cancelMutate, isPending: false })),
    useRunTrace: vi.fn((_runId: string, _enabled: boolean): unknown => ({
      data: undefined,
      isLoading: false,
      refetch: refetchTrace,
    })),
    useRunEvents: vi.fn((_runIds: string[]): unknown => ({ events: [], running: false })),
  };
});
vi.mock("@/lib/hooks/trace", () => ({ useRunTrace }));
vi.mock("@/lib/hooks/reviews", () => ({ useRunEvents, useCancelRun }));

import { RunTraceDrawer } from "./RunTraceDrawer";

beforeEach(() => {
  useRunTrace.mockImplementation(() => ({ data: TRACE, isLoading: false, refetch: refetchTrace }));
  useRunEvents.mockImplementation(() => ({ events: [], running: false }));
  refetchTrace.mockClear();
});

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <div data-theme="dark">{ui}</div>
    </NextIntlClientProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });
});

describe("Run Trace drawer for a run in progress", () => {
  it("opens on the live log and streams the run's events", () => {
    useRunTrace.mockImplementation(() => ({ data: undefined, isLoading: true, refetch: refetchTrace }));
    useRunEvents.mockImplementation((runIds: string[]) => ({
      running: runIds.length > 0,
      events: runIds.map((runId) => ({ runId, seq: 1, kind: "info", msg: "Reviewing src/config.ts", t: "10:00:01" })),
    }));
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} running onClose={() => {}} />);

    expect(useRunEvents).toHaveBeenLastCalledWith(["r1"]);
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText("Reviewing src/config.ts")).toBeInTheDocument();
  });

  it("offers Stop run only while the run is live, and stops just that run", () => {
    useRunTrace.mockImplementation(() => ({ data: undefined, isLoading: true, refetch: refetchTrace }));
    useRunEvents.mockImplementation((runIds: string[]) => ({ running: runIds.length > 0, events: [] }));
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} running onClose={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Stop run" }));
    expect(cancelMutate).toHaveBeenCalledWith("r1");

    cleanup();
    useRunTrace.mockImplementation(() => ({ data: TRACE, isLoading: false, refetch: refetchTrace }));
    useRunEvents.mockImplementation(() => ({ events: [], running: false }));
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Stop run" })).not.toBeInTheDocument();
  });

  it("fetches the saved trace again once the run finishes", () => {
    const { rerender } = renderWithIntl(
      <RunTraceDrawer runId="r1" agentName="Security" prNumber={482} running onClose={() => {}} />,
    );
    expect(refetchTrace).not.toHaveBeenCalled();

    rerender(
      <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
        <div data-theme="dark">
          <RunTraceDrawer runId="r1" agentName="Security" prNumber={482} running={false} onClose={() => {}} />
        </div>
      </NextIntlClientProvider>,
    );
    expect(refetchTrace).toHaveBeenCalledTimes(1);
  });
});
