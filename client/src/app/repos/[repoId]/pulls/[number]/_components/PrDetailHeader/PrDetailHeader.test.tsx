import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrDetail } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { PrDetailHeader } from "./PrDetailHeader";

const PR = {
  id: "pr1",
  number: 482,
  title: "Add rate limiter",
  author: "alice",
  branch: "feat/rl",
  base: "main",
  head_sha: "abc",
  additions: 10,
  deletions: 2,
  files_count: 3,
  status: "open",
  files: [],
  commits: [],
} as unknown as PrDetail;

function agent(id: string, name: string) {
  return {
    id,
    name,
    description: "",
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "",
    enabled: true,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
  };
}

/** Fake API: two enabled agents; the review POST answers with a multi-agent run. Returns the POSTs. */
function mockApi() {
  const posts: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (init?.method === "POST") {
        posts.push({ path, body: JSON.parse(String(init.body)) });
        return jsonResponse({ pr_id: "pr1", runs: [], reviews: [], multi_run_id: "mr1" });
      }
      if (path === "/agents") return jsonResponse([agent("a1", "Security"), agent("a2", "Style")]);
      if (path === "/agent-estimates") return jsonResponse([]);
      return jsonResponse({}, 404);
    }),
  );
  return posts;
}

afterEach(() => vi.unstubAllGlobals());

describe("PrDetailHeader — Run Review picker", () => {
  it("runs the checked agents as one multi-agent run: POST /pulls/:id/review with {agentIds} (AC6)", async () => {
    const posts = mockApi();
    const onRunStart = vi.fn();
    const onRunsStarted = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <PrDetailHeader
        pr={PR}
        prId="pr1"
        tab="overview"
        findingsCount={0}
        onSetTab={vi.fn()}
        onRunStart={onRunStart}
        onRunsStarted={onRunsStarted}
      />,
    );

    // Expect: the header trigger reads "Run Review"; both enabled agents start checked.
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    expect(await screen.findByRole("checkbox", { name: /Security/ })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: /Style/ }));
    await user.click(screen.getByRole("checkbox", { name: /Style/ }));
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));

    // Expect: one review request carrying exactly the picked agent ids, and the page told the run started.
    await waitFor(() => expect(onRunsStarted).toHaveBeenCalled());
    expect(posts).toEqual([{ path: "/pulls/pr1/review", body: { agentIds: ["a1", "a2"] } }]);
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });
});
