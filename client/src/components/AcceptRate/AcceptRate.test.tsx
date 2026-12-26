import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { AcceptRate } from "./AcceptRate";

describe("AcceptRate (CI-AC26)", () => {
  it("shows accepted ÷ (accepted + dismissed) with its denominator and the untriaged count, green from 60 %", () => {
    renderWithProviders(<AcceptRate accepted={39} dismissed={11} untriaged={12} />);

    // 39 / 50 = 78 %, a good rate → green
    expect(screen.getByText("78%")).toHaveStyle({ color: "var(--ok)" });
    // the denominator is named "triaged in studio" and the untriaged findings are counted next to it
    expect(screen.getByText("39/50 triaged in studio · 12 untriaged")).toBeInTheDocument();
  });

  it("shows a rate under 60 % in amber, at exactly 60 % in green, and keeps a zero untriaged count visible", () => {
    renderWithProviders(
      <>
        <AcceptRate accepted={59} dismissed={41} untriaged={0} suffix="accept" />
        <AcceptRate accepted={3} dismissed={2} untriaged={0} layout="stacked" />
      </>,
    );

    // 59 % is below the threshold → amber; the suffix follows the percent
    expect(screen.getByText("59% accept")).toHaveStyle({ color: "var(--warn)" });
    expect(screen.getByText("59/100 triaged in studio · 0 untriaged")).toBeInTheDocument();
    // 3 / 5 = 60 % is on the threshold → green
    expect(screen.getByText("60%")).toHaveStyle({ color: "var(--ok)" });
    expect(screen.getByText("3/5 triaged in studio · 0 untriaged")).toBeInTheDocument();
  });

  it("shows — with 'no triaged findings' when nothing was accepted or dismissed in the studio", () => {
    renderWithProviders(<AcceptRate accepted={0} dismissed={0} untriaged={7} />);

    // no denominator → no percentage at all, never 0 %
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    // CI findings and untouched studio findings are still counted as untriaged
    expect(screen.getByText("no triaged findings · 7 untriaged")).toBeInTheDocument();
  });
});
