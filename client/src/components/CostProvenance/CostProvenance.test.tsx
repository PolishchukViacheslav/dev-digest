import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CostSummary } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { CostProvenance } from "./CostProvenance";
import { provenanceOfAmounts, provenanceOfRuns } from "./helpers";
import { RunCostSource } from "./RunCostSource";
import { RunsWithoutCost } from "./RunsWithoutCost";

const summary = (over: Partial<CostSummary>): CostSummary => ({
  total_usd: 1,
  avg_usd: 0.5,
  billed_usd: 1,
  estimated_usd: 0,
  runs_with_cost: 2,
  runs_billed: 2,
  runs_estimated: 0,
  runs_source_unrecorded: 0,
  runs_without_cost: 0,
  basis: "billed",
  ...over,
});

describe("CostProvenance (APD-AC21)", () => {
  it("billed when all cost was reported, with no split and no source-not-recorded note", () => {
    renderWithProviders(<CostProvenance summary={summary({})} />);

    expect(screen.getByText("billed")).toBeInTheDocument();
    expect(screen.queryByText(/billed \$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/source not recorded/)).not.toBeInTheDocument();
  });

  it("estimated with the billed / estimated split when mixed, and est. in the compact variant", () => {
    const mixed = summary({
      billed_usd: 0.4,
      estimated_usd: 0.6,
      runs_billed: 1,
      runs_estimated: 1,
      basis: "mixed",
    });
    renderWithProviders(
      <>
        <CostProvenance summary={mixed} />
        <CostProvenance summary={mixed} variant="compact" />
      </>,
    );

    expect(screen.getByText("estimated")).toBeInTheDocument();
    expect(screen.getByText("billed $0.40 · estimated $0.60")).toBeInTheDocument();
    // compact: just the short mark, no split
    expect(screen.getByText("est.")).toBeInTheDocument();
    expect(screen.getAllByText(/billed \$0\.40/)).toHaveLength(1);
  });

  it("counts source not recorded as estimated", () => {
    renderWithProviders(
      <CostProvenance
        summary={summary({
          billed_usd: 0,
          estimated_usd: 1,
          runs_billed: 0,
          runs_estimated: 3,
          runs_source_unrecorded: 3,
          basis: "estimated",
        })}
      />,
    );

    expect(screen.getByText("estimated")).toBeInTheDocument();
    expect(screen.getByText("3 runs · source not recorded")).toBeInTheDocument();
    expect(screen.queryByText("billed")).not.toBeInTheDocument();
  });

  it("explains billed vs estimated on hover and on keyboard focus", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CostProvenance summary={summary({})} />);

    const info = screen.getByRole("button", { name: "About cost provenance" });
    // the explanation is the button's description, hidden until asked for
    expect(info).toHaveAccessibleDescription(/billed” is the charge the provider reported at call time/);
    expect(screen.getByRole("tooltip", { hidden: true })).not.toBeVisible();

    await user.hover(info);
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.unhover(info);
    expect(screen.getByRole("tooltip", { hidden: true })).not.toBeVisible();

    await user.tab();
    expect(info).toHaveFocus();
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("tooltip", { hidden: true })).not.toBeVisible();
  });

  it("shows <n> runs without cost and — when no run has a known cost", () => {
    renderWithProviders(
      <>
        <CostProvenance
          summary={summary({
            total_usd: null,
            avg_usd: null,
            basis: "none",
            runs_with_cost: 0,
            runs_without_cost: 4,
          })}
        />
        <RunsWithoutCost count={4} />
        <RunsWithoutCost count={1} />
        <RunsWithoutCost count={0} />
      </>,
    );

    // no known cost → no provenance mark at all; the runs without cost are counted, hidden at 0
    expect(screen.queryByText("billed")).not.toBeInTheDocument();
    expect(screen.queryByText("estimated")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "About cost provenance" })).not.toBeInTheDocument();
    expect(screen.getByText("4 runs without cost")).toBeInTheDocument();
    expect(screen.getByText("1 run without cost")).toBeInTheDocument();
    expect(screen.getAllByText(/without cost/)).toHaveLength(2);
  });

  it("marks each run's source and derives slice and run-list provenance", () => {
    renderWithProviders(
      <>
        <RunCostSource source="provider" />
        <RunCostSource source="estimate" />
        <RunCostSource source="unrecorded" />
        <RunCostSource source={null} />
      </>,
    );

    expect(screen.getByText("billed")).toBeInTheDocument();
    expect(screen.getByText("est.")).toBeInTheDocument();
    expect(screen.getByText("est. · source not recorded")).toBeInTheDocument();

    expect(provenanceOfAmounts({ billed_usd: 1, estimated_usd: 0 })).toBe("billed");
    expect(provenanceOfAmounts({ billed_usd: 1, estimated_usd: 0.1 })).toBe("estimated");
    expect(provenanceOfAmounts({ billed_usd: 0, estimated_usd: 0 })).toBeNull();
    expect(provenanceOfRuns([{ cost_source: "provider" }, { cost_source: null }])).toBe("billed");
    expect(provenanceOfRuns([{ cost_source: "provider" }, { cost_source: "unrecorded" }])).toBe("estimated");
    expect(provenanceOfRuns([{ cost_source: null }])).toBeNull();
  });
});
