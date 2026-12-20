import { describe, it, expect } from "vitest";
import type { RunSummary } from "@devdigest/shared";
import { runAnnouncement } from "./helpers";

const run = (run_id: string, status: string, findings_count: number | null = null): RunSummary => ({
  run_id,
  agent_id: "a1",
  agent_name: "Security Reviewer",
  provider: "openai",
  model: "gpt-4.1",
  status,
  error: null,
  duration_ms: null,
  tokens_in: null,
  tokens_out: null,
  cost_usd: null,
  findings_count,
  grounding: null,
  ran_at: null,
  score: null,
  blockers: null,
  multi_run_id: null,
});

describe("runAnnouncement", () => {
  it("says nothing when no run was watched on the page", () => {
    expect(runAnnouncement([], [], [run("old", "done", 4)])).toBeNull();
  });

  it("reports live runs, then waits until the history shows them settled", () => {
    expect(runAnnouncement(["r1", "r2"], ["r1", "r2"], [])).toEqual({ kind: "running", agents: 2 });
    // Active runs cleared before the run history refetched: not yet known how they ended.
    expect(runAnnouncement([], ["r1", "r2"], [run("r1", "running"), run("r2", "done", 1)])).toBeNull();
    expect(runAnnouncement([], ["r1", "r2"], [run("r1", "done", 2), run("r2", "done", 1)])).toEqual({
      kind: "finished",
      findings: 3,
    });
  });

  it("a failed run makes the batch failed; only cancelled runs read as cancelled", () => {
    expect(runAnnouncement([], ["r1", "r2"], [run("r1", "done", 2), run("r2", "failed")])).toEqual({ kind: "failed" });
    expect(runAnnouncement([], ["r1"], [run("r1", "cancelled")])).toEqual({ kind: "cancelled" });
    expect(runAnnouncement([], ["r1", "r2"], [run("r1", "cancelled"), run("r2", "done", 0)])).toEqual({
      kind: "finished",
      findings: 0,
    });
  });
});
