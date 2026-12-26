import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent, CiInstallation, CiRun, RunTrace } from "@devdigest/shared";
import { useAgent } from "@/lib/hooks/agents";
import { RepoProvider } from "@/lib/repo-context";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { CiTab } from "./CiTab";

// The agent page URL: tests set `nav.search`; closing a trace navigates through `nav.router`.
const nav = vi.hoisted(() => ({
  search: "tab=ci",
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/agents/ag1",
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => nav.router,
}));

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
};

const repo = (id: string, fullName: string) => {
  const [owner = "", name = ""] = fullName.split("/");
  return {
    id,
    workspace_id: "w1",
    owner,
    name,
    full_name: fullName,
    default_branch: "main",
    clone_path: null,
    last_polled_at: null,
    created_by: null,
  };
};
const REPOS = [repo("r1", "acme/payments-api"), repo("r2", "acme/billing-worker")];

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000 - 5_000).toISOString();

function installation(over: Partial<CiInstallation>): CiInstallation {
  return {
    id: "i1",
    agent_id: "ag1",
    repo: "acme/payments-api",
    target_type: "gha",
    status: "active",
    manifest_path: ".devdigest/agents/security-reviewer.yaml",
    manifest_version: 3,
    ci_file_version: "a1b2c3d4e5f6",
    setup_pr_url: "https://github.com/acme/payments-api/pull/12",
    setup_pr_number: 12,
    update_available: false,
    runs_ingested: true,
    installed_at: "2026-12-01T00:00:00Z",
    last_run: { status: "succeeded", ran_at: minutesAgo(4) },
    ...over,
  };
}

const installations = (): CiInstallation[] => [
  installation({}),
  installation({
    id: "i2",
    repo: "acme/billing-worker",
    target_type: "circle",
    status: "manual",
    manifest_version: 2,
    update_available: true,
    runs_ingested: false,
    setup_pr_url: null,
    setup_pr_number: null,
    last_run: null,
  }),
  installation({
    id: "i3",
    repo: "acme/web",
    status: "pr_open",
    setup_pr_url: "https://github.com/acme/web/pull/7",
    setup_pr_number: 7,
    last_run: null,
  }),
];

const RUN: CiRun = {
  id: "c1",
  run_id: "run1",
  agent_id: "ag1",
  agent_name: "Security Reviewer",
  repo: "acme/payments-api",
  pr_number: 482,
  pr_title: "Add rate limiting to public API endpoints",
  head_sha: "a".repeat(40),
  ran_at: "2026-12-20T08:42:00Z",
  duration_s: 7,
  status: "succeeded",
  error_kind: null,
  verdict: "request_changes",
  gate_triggered: true,
  findings: { critical: 2, warning: 0, suggestion: 0 },
  findings_count: 2,
  cost_usd: 0.07,
  source: "gha",
  actions_run_url: "https://github.com/acme/payments-api/actions/runs/1",
};

/** The stored trace of RUN (CI ingest). */
const RUN_TRACE: RunTrace = {
  config: {
    agent: "Security Reviewer",
    version: "3",
    provider: "openai",
    model: "gpt-4.1",
    pr: 482,
    source: "ci",
    commit_sha: "a".repeat(40),
    config_sha: null,
    runner_version: "1.2.3",
    dependencies: { reviewer_core: "0.4.0", node: "22.1.0" },
    repository: "acme/payments-api",
    actions_run_url: "https://github.com/acme/payments-api/actions/runs/1",
  },
  stats: {
    duration_ms: 7000,
    tokens_in: 900,
    tokens_out: 100,
    findings: 2,
    grounding: "2/2 passed",
    cost_usd: 0.07,
  },
  prompt_assembly: { system: "", user: "" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

type Api = {
  agent: Agent;
  installations: CiInstallation[];
  installationsStatus?: number;
  runs: CiRun[];
  calls: { method: string; path: string; search: string; body?: unknown }[];
};

function mockApi(api: Api) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      api.calls.push({ method, path: url.pathname, search: url.search, body });
      const path = url.pathname;
      if (path === "/agents/ag1" && method === "GET") return jsonResponse(api.agent);
      if (path === "/agents/ag1" && method === "PUT") {
        // A config change bumps the version: every installation exported before is now outdated.
        api.agent = { ...api.agent, ...body, version: api.agent.version + 1 };
        api.installations = api.installations.map((i) => ({ ...i, update_available: true }));
        return jsonResponse(api.agent);
      }
      if (path === "/agents/ag1/ci-installations") {
        if (api.installationsStatus) {
          return jsonResponse({ error: { code: "internal", message: "db down" } }, api.installationsStatus);
        }
        return jsonResponse(api.installations);
      }
      if (path === "/ci/runs") return jsonResponse(api.runs);
      if (path === "/ci/refresh") {
        return jsonResponse({
          accepted: 0,
          skipped: { rejected: 0, artifact_missing: 0, artifact_expired: 0, github_error: 0 },
          degraded: false,
          message: null,
        });
      }
      if (path === "/repos") return jsonResponse(REPOS);
      if (path === "/runs/run1/trace") return jsonResponse(RUN_TRACE);
      if (path === "/agents/ag1/export-ci")
        return jsonResponse({ installation: null, files: [], pr_url: null });
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

/** Renders the tab the way the agent page does: the agent comes from its query, so a saved
 *  "Fail CI on" reaches the tab through the cache. */
function Harness() {
  const { data: agent } = useAgent("ag1");
  return agent ? <CiTab agent={agent} /> : null;
}
const renderTab = () =>
  renderWithProviders(
    <RepoProvider>
      <Harness />
    </RepoProvider>,
  );

const count = (api: Api, method: string, path: string) =>
  api.calls.filter((c) => c.method === method && c.path === path).length;
const rowOf = (repoName: string) => screen.getByText(repoName).closest("li") as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  nav.search = "tab=ci";
  nav.router.replace.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("CiTab", () => {
  it("shows the deployment: badge, actions, Fail CI on, one row per repo, Add repository and the agent's CI runs (CI-AC22)", async () => {
    const api: Api = { agent: AGENT, installations: installations(), runs: [RUN], calls: [] };
    mockApi(api);
    renderTab();

    expect(await screen.findByRole("heading", { level: 2, name: "CI deployment" })).toBeInTheDocument();
    // Active = merged setup PR or manual install: payments-api and billing-worker, not the open PR.
    expect(screen.getByText("Active in 2 repos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update CI config" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to CI" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Exit non-zero when a finding at or above this severity lands. Pair with a required status check to block merges.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Critical" })).toBeChecked();

    const list = screen.getByRole("list", { name: "Repositories running this agent in CI" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);

    const payments = rowOf("acme/payments-api");
    expect(within(payments).getByText("GitHub Actions")).toBeInTheDocument();
    expect(within(payments).getByText("Active")).toBeInTheDocument();
    expect(within(payments).getByText("Succeeded")).toBeInTheDocument();
    expect(within(payments).getByText("4m ago")).toBeInTheDocument();
    expect(within(payments).getByText("CI file a1b2c3d4e5f6")).toBeInTheDocument();
    expect(within(payments).getByRole("link", { name: "Setup PR #12" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/pull/12",
    );
    expect(within(payments).queryByText("Update available")).not.toBeInTheDocument();

    const billing = rowOf("acme/billing-worker");
    expect(within(billing).getByText("CircleCI")).toBeInTheDocument();
    expect(within(billing).getByText("Manual")).toBeInTheDocument();
    expect(within(billing).getByText("Update available")).toBeInTheDocument();
    expect(within(billing).getByText("runs not ingested")).toBeInTheDocument();

    const web = rowOf("acme/web");
    expect(within(web).getByText("PR open")).toBeInTheDocument();
    expect(within(web).getByText("no CI runs yet")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Add repository" })).toBeInTheDocument();

    // CI run history: this agent's 20 newest runs, without an Agent column.
    const history = screen.getByRole("region", { name: "CI run history" });
    expect(await within(history).findByText("Add rate limiting to public API endpoints")).toBeInTheDocument();
    expect(within(history).queryByRole("columnheader", { name: "Agent" })).not.toBeInTheDocument();
    expect(api.calls.find((c) => c.path === "/ci/runs")?.search).toBe("?agent=ag1&limit=20");

    // Opening the tab refreshed CI results once.
    await waitFor(() => expect(count(api, "POST", "/ci/refresh")).toBe(1));
    expect(await screen.findByText("No new CI runs")).toBeInTheDocument();
  });

  it("opens a CI run's trace in place from the run history and closes back to the CI tab (CI-AC22, CI-AC36)", async () => {
    mockApi({ agent: AGENT, installations: installations(), runs: [RUN], calls: [] });
    const user = userEvent.setup();
    const { unmount } = renderTab();
    const history = await screen.findByRole("region", { name: "CI run history" });
    // "Trace" keeps the agent page and its tab, and names the run
    expect(await within(history).findByRole("link", { name: "Trace of #482" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=ci&trace=run1",
    );
    expect(screen.queryByRole("dialog", { name: /Agent run/ })).not.toBeInTheDocument();
    unmount();

    nav.search = "tab=ci&trace=run1";
    renderTab();
    const drawer = await screen.findByRole("dialog", { name: "Agent run · Security Reviewer" });
    // the run's CI provenance (CI-AC36)
    expect(await within(drawer).findByText("1.2.3")).toBeInTheDocument();
    expect(within(drawer).getByText("aaaaaaa")).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(nav.router.replace).toHaveBeenCalledWith("/agents/ag1?tab=ci", { scroll: false });
  });

  it("saves Fail CI on at once and marks installations Update available (CI-AC23, CI-AC24)", async () => {
    const api: Api = { agent: AGENT, installations: installations(), runs: [], calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    renderTab();
    await screen.findByRole("heading", { name: "CI deployment" });
    expect(within(rowOf("acme/payments-api")).queryByText("Update available")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Warning +" }));

    expect(screen.getByRole("radio", { name: "Warning +" })).toBeChecked();
    await waitFor(() =>
      expect(api.calls.find((c) => c.method === "PUT")?.body).toEqual({ ci_fail_on: "warning" }),
    );
    // The saved agent replaces the cached one, and the installations are reloaded as outdated.
    expect(await within(rowOf("acme/payments-api")).findByText("Update available")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Warning +" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Critical" })).not.toBeChecked();
  });

  it("shows no segment and a note when the agent fails on any severity (Q19)", async () => {
    mockApi({ agent: { ...AGENT, ci_fail_on: "any" }, installations: installations(), runs: [], calls: [] });
    renderTab();

    expect(await screen.findByText("Currently: any severity (set in Config)")).toBeInTheDocument();
    for (const name of ["Critical", "Warning +", "Never"]) {
      expect(screen.getByRole("radio", { name })).not.toBeChecked();
    }
  });

  it("shows the empty state whose Add to CI opens the wizard preset to the active repository (CI-AC25, CI-AC1)", async () => {
    localStorage.setItem("dd-repo", "r2");
    mockApi({ agent: AGENT, installations: [], runs: [], calls: [] });
    const user = userEvent.setup();
    renderTab();

    expect(await screen.findByText("Not in CI yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Deploy this agent to run automatically on every pull request in a repo's CI pipeline.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add to CI" }));
    const dialog = screen.getByRole("dialog", { name: "Export to CI" });
    expect(within(dialog).getByRole("radio", { name: /GitHub Actions/ })).toBeChecked();
    expect(await within(dialog).findByRole("combobox", { name: "Target repository" })).toHaveValue(
      "acme/billing-worker",
    );
  });

  it("re-exports the outdated installation from Update CI config, and Add repository starts a new export", async () => {
    localStorage.setItem("dd-repo", "r1");
    mockApi({ agent: AGENT, installations: installations(), runs: [], calls: [] });
    const user = userEvent.setup();
    renderTab();
    await screen.findByRole("heading", { name: "CI deployment" });

    // billing-worker is the outdated one: the wizard opens on its repository and CI system.
    await user.click(screen.getByRole("button", { name: "Update CI config" }));
    let dialog = screen.getByRole("dialog", { name: "Export to CI" });
    expect(within(dialog).getByRole("radio", { name: /CircleCI/ })).toBeChecked();
    expect(within(dialog).getByRole("combobox", { name: "Target repository" })).toHaveValue(
      "acme/billing-worker",
    );
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add repository" }));
    dialog = screen.getByRole("dialog", { name: "Export to CI" });
    expect(within(dialog).getByRole("radio", { name: /GitHub Actions/ })).toBeChecked();
    expect(within(dialog).getByRole("combobox", { name: "Target repository" })).toHaveValue(
      "acme/payments-api",
    );
  });

  it("shows an error with Retry when the installations cannot be loaded", async () => {
    const api: Api = {
      agent: AGENT,
      installations: installations(),
      installationsStatus: 500,
      runs: [],
      calls: [],
    };
    mockApi(api);
    const user = userEvent.setup();
    renderTab();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("The CI installations could not be loaded.")).toBeInTheDocument();

    api.installationsStatus = undefined;
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "CI deployment" })).toBeInTheDocument();
  });
});
