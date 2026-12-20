import { afterEach, describe, it, expect, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrMeta } from "@/lib/types";
import { jsonResponse, renderWithProviders } from "@/test/utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/hooks", () => ({ usePrReviews: () => ({ data: undefined, isError: false }) }));

import { PRRow } from "./PRRow";

const PR: PrMeta = {
  id: "pr-1",
  number: 482,
  title: "Add rate limiting to public API endpoints",
  author: "dev",
  branch: "feature/rate-limit",
  base: "main",
  head_sha: "abc",
  additions: 120,
  deletions: 8,
  files_count: 4,
  status: "reviewed",
  score: 62,
  findings_critical: 1,
  findings_warning: 1,
  findings_suggestion: 0,
};

function agent(id: string, name: string, enabled = true) {
  return { id, name, description: "", provider: "openai", model: "gpt-4.1", system_prompt: "", enabled, version: 1 };
}

/** Fake API for the row's picker: two enabled agents (and a disabled one); the run answers multi-run "mr7". */
function mockApi() {
  const requests: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      requests.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === "/agents") {
        return jsonResponse([agent("a1", "Security"), agent("a2", "Style"), agent("a3", "Legacy", false)]);
      }
      if (path === "/agent-estimates") return jsonResponse([]);
      if (method === "GET" && path === "/pulls/pr-1") return jsonResponse({ id: "pr-1", number: 482 });
      if (method === "POST" && path === "/pulls/pr-1/review") {
        return jsonResponse({
          pr_id: "pr-1",
          runs: [
            { run_id: "r1", agent_id: "a1", agent_name: "Security" },
            { run_id: "r2", agent_id: "a2", agent_name: "Style" },
          ],
          reviews: [],
          multi_run_id: "mr7",
        });
      }
      return jsonResponse({}, 404);
    }),
  );
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

describe("PRRow", () => {
  it("is one link per PR, reached by Tab, plus the run picker and the findings counts", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <PRRow pr={PR} repoId="repo-1" />
        <PRRow pr={{ ...PR, id: "pr-2", number: 483, title: "Bump deps", score: null, findings_critical: null }} repoId="repo-1" />
      </>,
    );

    await user.tab();
    const title = screen.getByRole("link", { name: "Add rate limiting to public API endpoints" });
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute("href", "/repos/repo-1/pulls/482");

    // The run picker sits right after the title, above the stretched link.
    await user.tab();
    expect(screen.getAllByRole("button", { name: "Run Review" })[0]).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("link", { name: /1 Critical, 1 Warning/ })).toHaveFocus();

    // A PR without findings has nothing but its title link and its picker.
    await user.tab();
    expect(screen.getByRole("link", { name: "Bump deps" })).toHaveFocus();
  });

  it("starts the checked agents on this row's PR and toasts a link to the multi-agent run (AC7)", async () => {
    const requests = mockApi();
    const user = userEvent.setup();
    renderWithProviders(<PRRow pr={PR} repoId="repo-1" />);

    await user.click(screen.getByRole("button", { name: "Run Review" }));
    // Expect: the picker offers the enabled agents, all checked.
    expect(await screen.findByRole("checkbox", { name: /Security/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Style/ })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));

    // Expect: the row's PR is synced, then one review request with exactly the checked agent ids.
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    const postAt = requests.findIndex((r) => r.method === "POST");
    expect(requests[postAt]).toEqual({ method: "POST", path: "/pulls/pr-1/review", body: { agentIds: ["a1", "a2"] } });
    const syncAt = requests.findIndex((r) => r.method === "GET" && r.path === "/pulls/pr-1");
    expect(syncAt).toBeGreaterThanOrEqual(0);
    expect(syncAt).toBeLessThan(postAt);

    // Expect: the toast "Started 2 agents on #482" with an "Open" link to this multi-agent run.
    const toast = within(screen.getByRole("status"));
    expect(await toast.findByText("Started 2 agents on #482")).toBeInTheDocument();
    expect(toast.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/multi-agent?run=mr7");
  });
});
