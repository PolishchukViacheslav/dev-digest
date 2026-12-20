import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { makeAgent, makeRun } from "../../fixtures";
import { MultiAgentView } from "./MultiAgentView";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.params,
  usePathname: () => "/multi-agent",
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "repo1", full_name: "acme/api" } }),
}));
// The shell needs the whole app context; only the breadcrumb matters here.
vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children, crumb }: { children: React.ReactNode; crumb?: { label: string }[] }) => (
    <div>
      <nav aria-label="crumb">{crumb?.map((c) => c.label).join(" › ")}</nav>
      {children}
    </div>
  ),
}));

const summary = (id: string, number: number) => ({
  id,
  pr_id: "pr1",
  pr_number: number,
  pr_title: "Add rate limiter",
  repo_full_name: "acme/api",
  ran_at: "2026-12-20T10:00:00.000Z",
  agent_count: 2,
  status: "done",
});

const pull = (id: string, number: number) => ({
  id,
  number,
  title: `Title ${number}`,
  author: "a",
  branch: "b",
  base: "main",
  head_sha: "x",
  additions: 1,
  deletions: 0,
  files_count: 1,
  status: "open",
});

function mockApi({
  agents = [makeAgent("a1", "Security"), makeAgent("a2", "Style")],
  runs = [summary("mr1", 482), summary("mr0", 480)],
  pulls = [] as ReturnType<typeof pull>[],
} = {}) {
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      if (path === "/agents") return jsonResponse(agents);
      if (path === "/multi-agent-runs") return jsonResponse(runs);
      if (path === "/multi-agent-runs/mr1") return jsonResponse(makeRun());
      if (path.endsWith("/reviews")) return jsonResponse([]);
      if (path === "/agent-estimates") return jsonResponse([]);
      if (path === "/repos/repo1/pulls") return jsonResponse(pulls);
      return jsonResponse({ error: "not found" }, 404);
    }),
  );
  return paths;
}

beforeEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.params = new URLSearchParams();
});
afterEach(() => vi.unstubAllGlobals());

describe("MultiAgentView", () => {
  it("opens the latest run with the recent-runs list and Start new review", async () => {
    mockApi();
    const user = userEvent.setup();
    renderWithProviders(<MultiAgentView />);

    // Expect: the latest run's header, meta row and columns; breadcrumb "Multi-Agent Review › #482".
    expect(await screen.findByRole("heading", { name: "Multi-Agent Review" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "crumb" })).toHaveTextContent("Multi-Agent Review › #482");
    expect(screen.getByText("2 selected agents · parallel")).toBeInTheDocument();
    expect(screen.getByText("#482")).toBeInTheDocument();
    expect(screen.getByText("Add rate limiter")).toBeInTheDocument();
    expect(screen.getByText(/2 agents · parallel fan-out · 9\.1s total · \$0\.12$/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Security" })).toBeInTheDocument();

    // Expect: the recent runs as "{repo} #{N} · {time} · {n} agents".
    const recent = screen.getByRole("combobox", { name: "Recent runs" });
    expect(within(recent).getAllByRole("option")).toHaveLength(2);
    expect(within(recent).getAllByRole("option")[0]).toHaveTextContent(/^acme\/api #482 · .* · 2 agents$/);

    // Expect: Start new review opens a blank Configure run; Configure run keeps this run's PR and agents.
    await user.click(screen.getByRole("button", { name: "Start new review" }));
    expect(nav.push).toHaveBeenLastCalledWith("/multi-agent?new=1", { scroll: false });
    await user.click(screen.getByRole("button", { name: "Configure run" }));
    expect(nav.push).toHaveBeenLastCalledWith("/multi-agent?new=1&pr=pr1&agents=a1%2Ca2", { scroll: false });

    // Expect: the layout choice and "View trace" live in the URL.
    await user.click(screen.getByRole("button", { name: "Tabs" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/multi-agent?view=tabs", { scroll: false });
    await user.click(
      within(screen.getByRole("region", { name: "Style" })).getByRole("button", { name: "View trace" }),
    );
    expect(nav.push).toHaveBeenLastCalledWith("/multi-agent?trace=r2", { scroll: false });
  });

  it("mounts the shared trace drawer for the agent run named in ?trace=", async () => {
    nav.params = new URLSearchParams("run=mr1&trace=r1&view=tabs");
    mockApi();
    renderWithProviders(<MultiAgentView />);

    // Expect: the drawer titled with that agent, in the Tabs layout the URL asked for.
    expect(await screen.findByText("Agent run · Security")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Security/ })).toBeInTheDocument();
  });

  it("shows Configure run when no run exists yet, and when ?new=1 asks for it", async () => {
    mockApi({ runs: [] });
    renderWithProviders(<MultiAgentView />);

    expect(await screen.findByRole("heading", { name: "Run a Multi-Agent Review" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "crumb" })).toHaveTextContent("Multi-Agent Review › Configure run");
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
  });

  it("?new=1&agents= (from the Agent Editor picker) opens Configure run with exactly those agents and no PR chosen (AC7)", async () => {
    nav.params = new URLSearchParams("new=1&agents=a1,a3");
    mockApi({
      agents: [makeAgent("a1", "Security"), makeAgent("a2", "Style"), makeAgent("a3", "Perf")],
      pulls: [pull("p1", 10)],
    });
    const user = userEvent.setup();
    renderWithProviders(<MultiAgentView />);

    // Expect: Configure run with no PR chosen, the run button counting the two preselected agents but disabled.
    expect(await screen.findByRole("heading", { name: "Run a Multi-Agent Review" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Select a pull request…" })).toBeInTheDocument();
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeDisabled();

    // Expect: once a PR is picked, exactly the agents from the URL are checked.
    await user.click(screen.getByRole("button", { name: "Select a pull request…" }));
    await user.click(screen.getByRole("menuitem", { name: "#10 · Title 10" }));
    expect(screen.getByRole("checkbox", { name: /Security/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Style/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Perf/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeEnabled();
  });

  it("no enabled agents shows No agents selected with a Configure run CTA", async () => {
    mockApi({ agents: [makeAgent("a1", "Security", false)] });
    const user = userEvent.setup();
    renderWithProviders(<MultiAgentView />);

    expect(await screen.findByText("No agents selected")).toBeInTheDocument();
    expect(
      screen.getByText("Pick at least one agent to fan out this review. Configure the run to choose agents."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Configure run" }));
    // Expect: the CTA leads to the Agents page.
    expect(nav.push).toHaveBeenCalledWith("/agents");
  });
});
