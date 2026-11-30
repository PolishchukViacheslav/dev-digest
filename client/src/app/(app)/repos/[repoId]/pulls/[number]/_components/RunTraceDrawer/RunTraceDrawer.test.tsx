import { describe, it, expect } from "vitest";
import { act, screen, fireEvent } from "@testing-library/react";
import type { RunTrace } from "@devdigest/shared";
import { eventSource, runEvent } from "@/test/fakeEventSource";
import { mockApi } from "@/test/mockApi";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { RunTraceDrawer } from "./RunTraceDrawer";

const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: {
    duration_ms: 8200,
    tokens_in: 12000,
    tokens_out: 1500,
    findings: 2,
    grounding: "2/2 passed",
    cost_usd: 0.014,
  },
  prompt_assembly: {
    system: "You are a reviewer.",
    skills: "### skill",
    memory: null,
    specs: null,
    user: "Review PR #482",
  },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

const noTrace = () => jsonResponse({ error: { code: "not_found", message: "No trace yet" } }, 404);

const drawer = (running: boolean) => (
  <div data-theme="dark">
    <RunTraceDrawer runId="r1" agentName="Security" prNumber={482} running={running} onClose={() => {}} />
  </div>
);

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", async () => {
    mockApi({ "GET /runs/r1/trace": TRACE });
    renderWithProviders(drawer(false));
    expect(await screen.findByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("switches to the live log tab", async () => {
    mockApi({ "GET /runs/r1/trace": TRACE });
    renderWithProviders(drawer(false));
    await screen.findByText("2/2 passed");
    fireEvent.click(screen.getByText("Live log"));
    // LiveLogStream renders its filter input, and a finished run shows its saved log.
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText("Starting review with agent Security")).toBeInTheDocument();
  });
});

describe("Run Trace drawer for a run in progress", () => {
  it("opens on the live log, streams the run's events and doesn't ask for the trace yet", () => {
    const calls = mockApi({ "GET /runs/r1/trace": noTrace });
    renderWithProviders(drawer(true));

    expect(eventSource().url).toMatch(/\/runs\/r1\/events$/);
    act(() => eventSource().send(runEvent("r1", 1, "info", "Reviewing src/config.ts")));
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText("Reviewing src/config.ts")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("fetches the saved trace again once the run finishes, after a dropped stream got a 404", async () => {
    let traceRequests = 0;
    mockApi({ "GET /runs/r1/trace": () => (++traceRequests === 1 ? noTrace() : TRACE) });
    const { rerender } = renderWithProviders(drawer(true));

    // The stream drops while the server still lists the run: the drawer asks for the trace
    // too early and gets a 404 (not retried).
    act(() => eventSource().drop());
    fireEvent.click(screen.getByText("Trace"));
    expect(await screen.findByText("No trace available yet.")).toBeInTheDocument();

    // The server reports the run finished: the trace is fetched again and shown.
    rerender(drawer(false));
    expect(await screen.findByText("2/2 passed")).toBeInTheDocument();
    expect(traceRequests).toBeGreaterThanOrEqual(2);
  });
});
