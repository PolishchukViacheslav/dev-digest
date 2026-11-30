import { describe, it, expect } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RunSummary } from "@devdigest/shared";
import type { QueryClient } from "@tanstack/react-query";
import { reviewQueries } from "@/lib/queries/reviewQueries";
import { type ActiveRun, runQueries } from "@/lib/queries/runQueries";
import { mockApi } from "@/test/mockApi";
import { createTestQueryClient, renderWithProviders } from "@/test/utils";
import { FindingsTab } from "./FindingsTab";

const doneRun: RunSummary = {
  run_id: "r1",
  agent_id: "a1",
  agent_name: "Security Reviewer",
  provider: "openai",
  model: "gpt-4.1",
  status: "done",
  error: null,
  duration_ms: 1000,
  tokens_in: 10,
  tokens_out: 5,
  cost_usd: null,
  findings_count: 3,
  grounding: null,
  ran_at: "2026-11-22T10:00:00.000Z",
  score: 60,
  blockers: 0,
};

const active = (runId: string): ActiveRun => ({
  run_id: runId,
  agent_id: "a1",
  agent_name: null,
  ran_at: null,
});

/** The tab's queries, as the server would answer them (the tab loads its own data). */
function seed(queryClient: QueryClient, { live, runs }: { live: string[]; runs: RunSummary[] }) {
  queryClient.setQueryData(runQueries.activeByPr("pr1").queryKey, live.map(active));
  queryClient.setQueryData(runQueries.byPr("pr1").queryKey, runs);
  queryClient.setQueryData(reviewQueries.byPr("pr1").queryKey, []);
}

const tab = <FindingsTab prId="pr1" prCommits={[]} onOpenTrace={() => {}} />;

describe("FindingsTab — run status for screen readers", () => {
  it("announces a running review, then how it ended", async () => {
    const queryClient = createTestQueryClient();
    seed(queryClient, { live: ["r1"], runs: [{ ...doneRun, status: "running" }] });
    renderWithProviders(tab, { queryClient });
    // (The toast region is a status region too, so the line is found by its text.)
    expect(screen.getByText("Review running (1 agent)")).toHaveAttribute("role", "status");

    // Query updates reach the component asynchronously (TanStack batches observer notifications).
    seed(queryClient, { live: [], runs: [{ ...doneRun, status: "running" }] });
    await waitFor(() => expect(screen.queryByText(/Review running/)).toBeNull());

    seed(queryClient, { live: [], runs: [doneRun] });
    expect(await screen.findByText("Review finished: 3 findings")).toHaveAttribute("role", "status");
  });
});

describe("FindingsTab — live review", () => {
  it("Cancel asks the server to cancel every live run, then rechecks the active runs", async () => {
    const calls = mockApi({
      "POST /runs/r1/cancel": { ok: true },
      "POST /runs/r2/cancel": { ok: true },
      "GET /pulls/pr1/runs/active": [],
    });
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    seed(queryClient, { live: ["r1", "r2"], runs: [] });
    renderWithProviders(tab, { queryClient });

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(calls.some((c) => c.method === "GET" && c.path === "/pulls/pr1/runs/active")).toBe(true),
    );
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/runs/r1/cancel",
      "/runs/r2/cancel",
    ]);
  });

  it("shows no 'No findings yet' message while a review is still running", async () => {
    const queryClient = createTestQueryClient();
    seed(queryClient, { live: ["r1"], runs: [] });
    renderWithProviders(tab, { queryClient });
    expect(screen.getByText("Review in progress…")).toBeInTheDocument();
    expect(screen.queryByText("No findings yet")).toBeNull();

    seed(queryClient, { live: [], runs: [] });
    expect(await screen.findByText("No findings yet")).toBeInTheDocument();
  });
});
