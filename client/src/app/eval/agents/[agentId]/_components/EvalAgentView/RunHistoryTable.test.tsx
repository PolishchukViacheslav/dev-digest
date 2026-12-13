import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { EvalRunSummary } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { RunHistoryTable } from "./RunHistoryTable";

const run = (over: Partial<EvalRunSummary> = {}): EvalRunSummary =>
  ({
    id: "r1",
    agent_id: "a1",
    agent_name: "Sec",
    status: "completed",
    error: null,
    started_at: "2026-12-10T10:00:00Z",
    finished_at: "2026-12-10T10:01:05Z",
    progress: { done: 20, total: 20 },
    agent_version: 7,
    provider: "openrouter",
    model: "deepseek/deepseek-v4-flash",
    dataset: { version: "a".repeat(64), short: "9b2004dc", cases: 20 },
    metrics: {
      recall: 0.8,
      precision: 0.9,
      citation_pass_rate: 0.75,
      passed: 17,
      scored: 20,
      errored: 0,
      must_find_total: 10,
      must_not_flag_total: 10,
      findings_kept: 30,
      invalid_citations: 1,
    },
    cost_usd: 0.0123,
    tokens_in: 1,
    tokens_out: 1,
    duration_ms: 65000,
    ...over,
  }) as EvalRunSummary;

describe("RunHistoryTable (EP-AC16)", () => {
  it("shows every column of a finished run: start, status, version, model, dataset, metrics, pass, cost, duration", () => {
    renderWithProviders(<RunHistoryTable runs={[run()]} selected={[]} onToggle={vi.fn()} onCompare={vi.fn()} />);

    for (const header of ["Started", "Status", "Version", "Model", "Dataset", "Recall", "Precision", "Citation", "Pass", "Cost", "Duration"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    const row = screen.getAllByRole("row")[1] as HTMLElement;
    const cells = within(row).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(
      expect.arrayContaining(["v7", "deepseek/deepseek-v4-flash", "9b2004dc", "80%", "90%", "75%"]),
    );
    expect(within(row).getByText(/17\s*\/\s*20/)).toBeInTheDocument();
    expect(within(row).getByText(/\$0\.01/)).toBeInTheDocument();
    expect(within(row).getByText("1m 05s")).toBeInTheDocument();
  });

  it("a running run shows progress and no metric values", () => {
    renderWithProviders(
      <RunHistoryTable
        runs={[run({ id: "r2", status: "running", metrics: null, cost_usd: null, duration_ms: null, progress: { done: 3, total: 8 } })]}
        selected={[]}
        onToggle={vi.fn()}
        onCompare={vi.fn()}
      />,
    );
    const row = screen.getAllByRole("row")[1] as HTMLElement;
    expect(within(row).getByText(/3\s*\/\s*8/)).toBeInTheDocument();
    expect(row.textContent).not.toMatch(/%/);
  });
});
