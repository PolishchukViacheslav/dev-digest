import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RunTrace } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { RunTraceSlot } from "./RunTraceSlot";

// The page URL: tests set `nav.search`; closing navigates through `nav.router`.
const nav = vi.hoisted(() => ({
  search: "",
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/ci-runs",
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => nav.router,
}));

const LOCAL_TRACE: RunTrace = {
  config: {
    agent: "Security Reviewer",
    version: "4",
    provider: "openai",
    model: "gpt-4.1",
    pr: 482,
    source: "local",
  },
  stats: {
    duration_ms: 8200,
    tokens_in: 12000,
    tokens_out: 1500,
    findings: 2,
    grounding: "2/2 passed",
    cost_usd: 0.014,
  },
  prompt_assembly: { system: "You are a reviewer.", user: "Review PR #482" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

function stubTrace(trace: RunTrace | null) {
  const fetchMock = vi.fn(async (url: string) =>
    trace && url.endsWith("/runs/run-1/trace")
      ? jsonResponse(trace)
      : jsonResponse({ error: { code: "not_found", message: "no trace" } }, 404),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  nav.search = "";
  nav.router.replace.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("RunTraceSlot", () => {
  it("renders nothing and loads nothing while no run is named in ?trace=", () => {
    const fetchMock = stubTrace(LOCAL_TRACE);
    nav.search = "days=7";
    renderWithProviders(<RunTraceSlot />);
    // no drawer, no trace request
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("opens the named run's trace in place, titled from the trace, and Close drops only ?trace=", async () => {
    stubTrace(LOCAL_TRACE);
    nav.search = "days=7&trace=run-1&agent=ag1";
    const user = userEvent.setup();
    renderWithProviders(<RunTraceSlot />);

    // agent and PR come from the stored trace (the page passes only the run id)
    const drawer = await screen.findByRole("dialog", { name: "Agent run · Security Reviewer" });
    expect(await within(drawer).findByText("PR #482 · completed")).toBeInTheDocument();
    expect(within(drawer).getByText("gpt-4.1")).toBeInTheDocument();
    // a page that opens a run by id has no findings list, so the section is left out
    expect(within(drawer).queryByText("No findings for this run.")).not.toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    // the page and its filters stay; only the trace param goes
    expect(nav.router.replace).toHaveBeenCalledWith("/ci-runs?days=7&agent=ag1", { scroll: false });
  });

  it("says so when the run has no stored trace", async () => {
    stubTrace(null);
    nav.search = "trace=run-1";
    renderWithProviders(<RunTraceSlot />);
    // a stale or foreign run id: the drawer opens with an explanation, not a crash
    expect(await screen.findByText("No trace available yet.")).toBeInTheDocument();
  });
});
