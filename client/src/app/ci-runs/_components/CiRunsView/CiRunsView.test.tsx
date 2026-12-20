import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CiRefreshResult, CiRun, RunTrace } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { CiRunsView } from "./CiRunsView";

vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// The page URL: tests set `nav.search`, and the view navigates through `nav.router`.
const nav = vi.hoisted(() => ({
  search: "",
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/ci-runs",
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => nav.router,
}));

const SEC_ID = "11111111-1111-4111-8111-111111111111";
const PERF_ID = "22222222-2222-4222-8222-222222222222";
const AGENTS = [
  { id: SEC_ID, name: "Security Reviewer", enabled: false },
  { id: PERF_ID, name: "Performance Reviewer", enabled: true },
];

function ciRun(id: string, prTitle: string, over: Partial<CiRun> = {}): CiRun {
  return {
    id,
    run_id: `run-${id}`,
    agent_id: SEC_ID,
    agent_name: "Security Reviewer",
    repo: "acme/payments-api",
    pr_number: 482,
    pr_title: prTitle,
    head_sha: "a".repeat(40),
    ran_at: "2026-06-01T08:42:00Z",
    duration_s: 7,
    status: "succeeded",
    error_kind: null,
    verdict: "comment",
    gate_triggered: false,
    findings: { critical: 0, warning: 1, suggestion: 0 },
    findings_count: 1,
    cost_usd: 0.05,
    source: "gha",
    actions_run_url: "https://github.com/acme/payments-api/actions/runs/1",
    ...over,
  };
}

const REFRESHED: CiRefreshResult = {
  accepted: 2,
  skipped: { rejected: 1, artifact_missing: 0, artifact_expired: 0, github_error: 0 },
  degraded: false,
  message: null,
};

type Api = {
  runs: CiRun[];
  runsStatus?: number;
  refresh: CiRefreshResult;
  agents?: typeof AGENTS;
  /** Stored traces by agent run id (`GET /runs/:id/trace`). */
  traces?: Record<string, RunTrace>;
  calls: { method: string; path: string; search: string }[];
};

function mockApi(api: Api) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      api.calls.push({ method, path: url.pathname, search: url.search });
      if (url.pathname === "/ci/runs" && method === "GET") {
        if (api.runsStatus)
          return jsonResponse({ error: { code: "internal", message: "db down" } }, api.runsStatus);
        return jsonResponse(api.runs);
      }
      if (url.pathname === "/ci/refresh" && method === "POST") return jsonResponse(api.refresh);
      if (url.pathname === "/agents") return jsonResponse(api.agents ?? AGENTS);
      if (url.pathname === "/repos") return jsonResponse([]);
      const traceRunId = /^\/runs\/([^/]+)\/trace$/.exec(url.pathname)?.[1];
      const trace = traceRunId ? api.traces?.[traceRunId] : undefined;
      if (trace) return jsonResponse(trace);
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

const count = (api: Api, method: string, path: string) =>
  api.calls.filter((c) => c.method === method && c.path === path).length;

beforeEach(() => {
  nav.search = "";
  nav.router.push.mockClear();
  nav.router.replace.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CiRunsView", () => {
  it("lists runs, refreshes once on open with a skipped-count notice, and Refresh updates the table (CI-AC19, CI-AC20)", async () => {
    const api: Api = { runs: [ciRun("a", "Add rate limiting")], refresh: REFRESHED, calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<CiRunsView />);

    // Header as designed.
    expect(screen.getByRole("heading", { level: 1, name: "CI Runs" })).toBeInTheDocument();
    expect(screen.getByText("Agent reviews executed inside CI · not local runs")).toBeInTheDocument();
    expect(screen.getByText("auto-refresh on")).toBeInTheDocument();

    // The runs of the default period (7 days) are listed.
    expect(await screen.findByText("Add rate limiting")).toBeInTheDocument();
    expect(api.calls.find((c) => c.path === "/ci/runs")?.search).toBe("?days=7");

    // Opening the page refreshed once and reported what it ingested and skipped.
    expect(await screen.findByText("2 new CI runs ingested · skipped: 1 rejected")).toBeInTheDocument();
    expect(count(api, "POST", "/ci/refresh")).toBe(1);

    // "Refresh" refreshes again and the table shows the newly ingested run without a reload.
    api.runs = [ciRun("b", "Fix flaky checkout test"), ...api.runs];
    api.refresh = { ...REFRESHED, accepted: 1, skipped: { ...REFRESHED.skipped, rejected: 0 } };
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Fix flaky checkout test")).toBeInTheDocument();
    expect(await screen.findByText("1 new CI run ingested")).toBeInTheDocument();
    expect(count(api, "POST", "/ci/refresh")).toBe(2);
  });

  it("opens a run's trace in place from its Trace link, with the CI provenance, and keeps the filters on close (CI-AC20, CI-AC36)", async () => {
    const ciTrace: RunTrace = {
      config: {
        agent: "Security Reviewer",
        version: "5",
        provider: "openrouter",
        model: "m-1",
        pr: 482,
        source: "ci",
        commit_sha: "fedcba9876543210fedcba9876543210fedcba98",
        config_sha: null,
        runner_version: "0.9.0",
        dependencies: { reviewer_core: "0.4.0", node: "22.12.0" },
        repository: "acme/payments-api",
        actions_run_url: "https://github.com/acme/payments-api/actions/runs/1",
      },
      stats: {
        duration_ms: 7000,
        tokens_in: 900,
        tokens_out: 100,
        findings: 1,
        grounding: "1/1 passed",
        cost_usd: 0.05,
      },
      prompt_assembly: { system: "", user: "" },
      tool_calls: [],
      raw_output: "",
      memory_pulled: [],
      specs_read: [],
      log: [{ t: "00.20", kind: "info", msg: "[agent-runner] diff: 3 files" }],
    };
    const api: Api = {
      runs: [ciRun("a", "Add rate limiting")],
      refresh: REFRESHED,
      traces: { "run-a": ciTrace },
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();

    nav.search = "days=30";
    const { unmount } = renderWithProviders(<CiRunsView />);
    // the Trace link opens the drawer on this page, keeping the filters
    expect(await screen.findByRole("link", { name: "Trace of #482" })).toHaveAttribute(
      "href",
      "/ci-runs?days=30&trace=run-a",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();

    nav.search = "days=30&trace=run-a";
    renderWithProviders(<CiRunsView />);
    const drawer = await screen.findByRole("dialog", { name: "Agent run · Security Reviewer" });
    // CI-AC36: source CI, manifest version, short commit, runner and dependency versions, Actions link
    expect(await within(drawer).findByText("v5")).toBeInTheDocument();
    expect(within(drawer).getByText("fedcba9")).toBeInTheDocument();
    expect(within(drawer).getByText("0.9.0")).toBeInTheDocument();
    expect(within(drawer).getByText("reviewer_core 0.4.0 · node 22.12.0")).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: "Open on GitHub Actions" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/actions/runs/1",
    );
    // the runner log is on the Live log tab
    await user.click(within(drawer).getByText("log"));
    expect(within(drawer).getByText("[agent-runner] diff: 3 files")).toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(nav.router.replace).toHaveBeenLastCalledWith("/ci-runs?days=30", { scroll: false });
  });

  it("reads the filters from the URL and writes chip choices back to it (CI-AC21)", async () => {
    nav.search = `days=30&agent=${SEC_ID}&status=failed&repo=bad%20value`;
    const api: Api = { runs: [ciRun("a", "Add rate limiting")], refresh: REFRESHED, calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<CiRunsView />);
    await screen.findByText("Add rate limiting");

    // The API gets the valid filters; the malformed repo is dropped instead of failing the request.
    expect(api.calls.find((c) => c.path === "/ci/runs")?.search).toBe(
      `?days=30&agent=${SEC_ID}&status=failed`,
    );

    // The chips show the current values, the agent by name once the agents load.
    const filters = screen.getByRole("group", { name: "Filter CI runs" });
    expect(within(filters).getByRole("button", { name: "Last 30 days" })).toBeInTheDocument();
    expect(await within(filters).findByRole("button", { name: "Security Reviewer" })).toBeInTheDocument();
    expect(within(filters).getByRole("button", { name: "All repos" })).toBeInTheDocument();
    expect(within(filters).getByRole("button", { name: "Failed" })).toBeInTheDocument();
    expect(within(filters).getByRole("button", { name: "All sources" })).toBeInTheDocument();

    // Choosing the default period drops it from the URL; other filters stay.
    await user.click(within(filters).getByRole("button", { name: "Last 30 days" }));
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));
    expect(nav.router.replace).toHaveBeenLastCalledWith(`/ci-runs?agent=${SEC_ID}&status=failed`, {
      scroll: false,
    });

    // Clearing the status and choosing a source.
    await user.click(within(filters).getByRole("button", { name: "Failed" }));
    await user.click(screen.getByRole("menuitem", { name: "All statuses" }));
    expect(nav.router.replace).toHaveBeenLastCalledWith(`/ci-runs?days=30&agent=${SEC_ID}`, {
      scroll: false,
    });
    await user.click(within(filters).getByRole("button", { name: "All sources" }));
    await user.click(screen.getByRole("menuitem", { name: "GitHub Actions" }));
    expect(nav.router.replace).toHaveBeenLastCalledWith(
      `/ci-runs?days=30&agent=${SEC_ID}&status=failed&source=gha`,
      {
        scroll: false,
      },
    );
  });

  it("shows the empty state whose CTA opens the first enabled agent's CI tab (CI-AC25)", async () => {
    const api: Api = { runs: [], refresh: REFRESHED, calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<CiRunsView />);

    expect(await screen.findByText("No CI runs yet")).toBeInTheDocument();
    expect(
      screen.getByText("Once you export an agent to CI, every automated review shows up here."),
    ).toBeInTheDocument();
    // Once the agents are known: Security Reviewer is disabled, so the CTA opens Performance Reviewer.
    await waitFor(() => expect(queryClient.getQueryData(["agents"])).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Set up CI for an agent" }));
    expect(nav.router.push).toHaveBeenCalledWith(`/agents/${PERF_ID}?tab=ci`);
  });

  it("sends the CTA to the Agents list when no agent is enabled, and says so when filters hide every run", async () => {
    const api: Api = {
      runs: [],
      refresh: REFRESHED,
      agents: [{ id: SEC_ID, name: "Security Reviewer", enabled: false }],
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();
    const { queryClient, unmount } = renderWithProviders(<CiRunsView />);
    await screen.findByText("No CI runs yet");
    await waitFor(() => expect(queryClient.getQueryData(["agents"])).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Set up CI for an agent" }));
    expect(nav.router.push).toHaveBeenCalledWith("/agents");
    unmount();

    nav.search = "status=failed";
    renderWithProviders(<CiRunsView />);
    expect(await screen.findByText("No CI runs match these filters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Set up CI for an agent" })).not.toBeInTheDocument();
  });

  it("shows an error with Retry when the runs cannot be loaded", async () => {
    const api: Api = { runs: [], runsStatus: 500, refresh: REFRESHED, calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderWithProviders(<CiRunsView />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("The CI runs could not be loaded.")).toBeInTheDocument();

    api.runsStatus = undefined;
    api.runs = [ciRun("a", "Add rate limiting")];
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Add rate limiting")).toBeInTheDocument();
  });

  it("auto-refreshes every 60 s while the page is visible, never while hidden, and stops on unmount (Q13)", async () => {
    // Only intervals are faked. RTL's waitFor polls with setInterval as well, so each refresh below
    // changes the notice text and the test waits for that text (found through DOM mutations).
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const api: Api = { runs: [], refresh: REFRESHED, calls: [] };
    mockApi(api);
    const accepted = (n: number) => ({
      ...REFRESHED,
      accepted: n,
      skipped: { ...REFRESHED.skipped, rejected: 0 },
    });
    const { unmount } = renderWithProviders(<CiRunsView />);
    expect(await screen.findByText("2 new CI runs ingested · skipped: 1 rejected")).toBeInTheDocument();
    expect(count(api, "POST", "/ci/refresh")).toBe(1);

    api.refresh = accepted(1);
    vi.advanceTimersByTime(59_000);
    expect(count(api, "POST", "/ci/refresh")).toBe(1);
    vi.advanceTimersByTime(1_000);
    expect(await screen.findByText("1 new CI run ingested")).toBeInTheDocument();
    expect(count(api, "POST", "/ci/refresh")).toBe(2);

    // A hidden tab skips its tick; the next visible tick refreshes once.
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    vi.advanceTimersByTime(60_000);
    visibility.mockRestore();
    api.refresh = accepted(3);
    vi.advanceTimersByTime(60_000);
    expect(await screen.findByText("3 new CI runs ingested")).toBeInTheDocument();
    expect(count(api, "POST", "/ci/refresh")).toBe(3);

    unmount();
    vi.advanceTimersByTime(120_000);
    await Promise.resolve();
    expect(count(api, "POST", "/ci/refresh")).toBe(3);
  });
});
