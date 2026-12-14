import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import type { EvalMetrics, EvalRunSummary } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { EvalMetricTiles } from "./EvalMetricTiles";

const metrics = (over: Partial<EvalMetrics> = {}): EvalMetrics => ({
  recall: 0.82,
  precision: 0.9,
  citation_pass_rate: 0.75,
  passed: 17,
  scored: 20,
  errored: 1,
  must_find_total: 10,
  must_not_flag_total: 10,
  findings_kept: 30,
  invalid_citations: 3,
  ...over,
});
const run = (m: EvalMetrics | null) => ({ id: "r", status: "completed", metrics: m }) as EvalRunSummary;

describe("EvalMetricTiles", () => {
  it("shows ratios with deltas, invalid citations and pass x/y from the latest finished run", () => {
    renderWithProviders(
      <EvalMetricTiles
        latest={run(metrics())}
        previous={run(metrics({ recall: 0.78, precision: 0.92, citation_pass_rate: 0.75 }))}
        variant="tab"
      />,
    );
    const recall = screen.getByText("Recall").closest("div") as HTMLElement;
    expect(within(recall).getByText("82%")).toBeInTheDocument();
    expect(within(recall).getByText("▲ 4 pts")).toBeInTheDocument();
    const precision = screen.getByText("Precision").closest("div") as HTMLElement;
    expect(within(precision).getByText("▼ 2 pts")).toBeInTheDocument();
    const citation = screen.getByText("Citation").closest("div") as HTMLElement;
    expect(within(citation).getByText("± 0 pts")).toBeInTheDocument();
    expect(within(citation).getByText("3 invalid")).toBeInTheDocument();
    const pass = screen.getByText("Pass").closest("div") as HTMLElement;
    expect(within(pass).getByText("17/20")).toBeInTheDocument();
    expect(within(pass).getByText("1 errored")).toBeInTheDocument();
  });

  it("shows no metric values without a finished run", () => {
    renderWithProviders(<EvalMetricTiles latest={null} previous={null} variant="tab" />);
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/pts/)).not.toBeInTheDocument();
  });
});
