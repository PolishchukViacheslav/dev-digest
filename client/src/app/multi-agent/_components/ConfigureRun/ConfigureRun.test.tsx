import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { makeAgent } from "../../fixtures";
import { ConfigureRun } from "./ConfigureRun";

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "repo1", full_name: "acme/api" } }),
}));

const pull = (id: string, number: number, status: string) => ({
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
  status,
});

/** Fake API: three PRs (one merged), estimates for Security and Style only. Returns the recorded requests. */
function mockApi() {
  const requests: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      requests.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === "/repos/repo1/pulls") {
        return jsonResponse([
          pull("p1", 10, "open"),
          pull("p2", 12, "needs_review"),
          pull("p3", 11, "merged"),
        ]);
      }
      if (path === "/agent-estimates") {
        return jsonResponse([
          { agent_id: "a1", avg_duration_ms: 8200, avg_cost_usd: 0.06, sample_runs: 4 },
          { agent_id: "a2", avg_duration_ms: 3000, avg_cost_usd: 0.14, sample_runs: 2 },
        ]);
      }
      if (method === "POST" && path === "/pulls/p2/review") {
        return jsonResponse({ pr_id: "p2", runs: [], reviews: [], multi_run_id: "mr9" });
      }
      return jsonResponse({}, 200);
    }),
  );
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

const agents = [makeAgent("a1", "Security"), makeAgent("a2", "Style"), makeAgent("a3", "Perf")];
const ORDER = ["a1", "a2", "a3"];

describe("ConfigureRun", () => {
  it("shows the no-PR box instead of the agents until a PR is chosen, then one Select all / Clear all link and the labelled run button", async () => {
    mockApi();
    const user = userEvent.setup();
    renderWithProviders(
      <ConfigureRun
        agents={agents}
        agentOrder={ORDER}
        preselectedPrId={null}
        preselectedAgentIds={[]}
        onStarted={vi.fn()}
      />,
    );

    // Expect: the design's heading and intro, step 2 replaced by the empty box, no select link, run button disabled.
    expect(await screen.findByRole("heading", { name: "Run a Multi-Agent Review" })).toBeInTheDocument();
    expect(screen.getByText(/they run in parallel and you compare their findings side by side/)).toBeInTheDocument();
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
    expect(screen.getByText("Choose which PR to review above, then select the agents to run on it.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select all" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run multi-agent review (3)" })).toBeDisabled();

    // Expect: merged PRs are not offered; the rest are "#N · title", newest first.
    await user.click(await screen.findByRole("button", { name: "Select a pull request…" }));
    expect(screen.getAllByRole("menuitem").map((o) => o.textContent)).toEqual(["#12 · Title 12", "#10 · Title 10"]);
    await user.click(screen.getByRole("menuitem", { name: "#12 · Title 12" }));
    expect(screen.getByRole("button", { name: "#12 · Title 12" })).toBeInTheDocument();

    // Expect: the agent cards with their estimate (max time, summed cost in the design's 2-decimal form).
    expect(screen.getByRole("checkbox", { name: /Security/ })).toBeChecked();
    expect(screen.getByText("≈ 8.2s · $0.20 · parallel fan-out")).toBeInTheDocument();
    expect(screen.getByText("no history")).toBeInTheDocument();
    expect(screen.getByText("8.2s · $0.06")).toBeInTheDocument();

    // Expect: all selected → "Clear all"; one link that toggles.
    expect(screen.queryByRole("button", { name: "Select all" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Style/ }));
    await user.click(screen.getByRole("checkbox", { name: /Perf/ }));
    expect(screen.getByRole("button", { name: "Run 1 agent" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Select all" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Run multi-agent review (3)" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByRole("button", { name: "Select agents" })).toBeDisabled();
  });

  it("starts one run of the selected agents on the chosen PR and opens its results", async () => {
    const requests = mockApi();
    const onStarted = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <ConfigureRun
        agents={agents}
        agentOrder={ORDER}
        preselectedPrId="p2"
        preselectedAgentIds={["a1", "a3"]}
        onStarted={onStarted}
      />,
    );

    await user.click(await screen.findByRole("button", { name: "Run multi-agent review (2)" }));

    // Expect: the PR is synced first, then one review request with exactly the selected agent ids.
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith("mr9"));
    const post = requests.find((r) => r.method === "POST");
    expect(post).toMatchObject({ path: "/pulls/p2/review", body: { agentIds: ["a1", "a3"] } });
    expect(requests.some((r) => r.method === "GET" && r.path === "/pulls/p2")).toBe(true);
  });
});
