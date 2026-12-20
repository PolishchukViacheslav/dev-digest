import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { UseMutationResult } from "@tanstack/react-query";
import type { RunSummary } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: true }),
  useDeleteReview: () => ({ mutate: vi.fn(), isPending: false }),
  useFindingAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { FindingsTab } from "./FindingsTab";

const cancel = { mutate: vi.fn(), isPending: false } as unknown as UseMutationResult<unknown, unknown, string, unknown>;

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
  multi_run_id: null,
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
      cancelMutation={cancel}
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
