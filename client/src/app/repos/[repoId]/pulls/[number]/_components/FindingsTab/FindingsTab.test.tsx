import { describe, it, expect } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RunSummary } from "@devdigest/shared";
import { runQueries } from "@/lib/queries/runQueries";
import { mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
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

function tab(liveRunIds: string[], prRuns: RunSummary[]) {
  return (
    <FindingsTab
      prId="pr1"
      liveRunIds={liveRunIds}
      reviewRunning={liveRunIds.length > 0}
      lethalTrifecta={[]}
      runs={[]}
      prRuns={prRuns}
      prCommits={[]}
      onOpenTrace={() => {}}
      onDelete={() => {}}
      onRunDone={() => {}}
    />
  );
}

describe("FindingsTab — run status for screen readers", () => {
  it("announces a running review, then how it ended", () => {
    const { rerender } = renderWithProviders(tab(["r1"], [{ ...doneRun, status: "running" }]));
    // (The toast region is a status region too, so the line is found by its text.)
    expect(screen.getByText("Review running (1 agent)")).toHaveAttribute("role", "status");

    rerender(tab([], [{ ...doneRun, status: "running" }]));
    expect(screen.queryByText(/Review running/)).toBeNull();

    rerender(tab([], [doneRun]));
    expect(screen.getByText("Review finished: 3 findings")).toHaveAttribute("role", "status");
  });
});

describe("FindingsTab — live review", () => {
  it("Cancel asks the server to cancel every live run, then rechecks the active runs", async () => {
    const calls = mockApi({
      "POST /runs/r1/cancel": { ok: true },
      "POST /runs/r2/cancel": { ok: true },
    });
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(tab(["r1", "r2"], []));
    const active = runQueries.activeByPr("pr1").queryKey;
    queryClient.setQueryData(active, []);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(queryClient.getQueryState(active)?.isInvalidated).toBe(true));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /runs/r1/cancel", "POST /runs/r2/cancel"]);
  });
});
