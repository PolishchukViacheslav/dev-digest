import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { StatsWindow } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { StatsWindowCaption } from "./StatsWindowCaption";

const base: StatsWindow = {
  kind: "preset",
  preset_days: 30,
  days: 30,
  from: "2026-11-28",
  to: "2026-12-27",
  start: "2026-11-28T00:00:00.000Z",
  end: "2026-12-27T15:30:00.000Z",
  ends_now: true,
  previous_start: "2026-10-29T00:00:00.000Z",
  series_unit: "day",
};
const year = new Date().getUTCFullYear();

describe("StatsWindowCaption", () => {
  it("adds No data before <date> only when data_since is after the window start", () => {
    const { rerender } = renderWithProviders(
      <StatsWindowCaption
        window={{ ...base, from: `${year}-03-01`, start: `${year}-03-01T00:00:00.000Z` }}
        dataSince={`${year}-03-10T08:00:00.000Z`}
      />,
    );
    expect(screen.getByText(/30 days · Mar 1 – now/)).toBeInTheDocument();
    expect(screen.getByText(/No data before Mar 10/)).toBeInTheDocument();

    rerender(
      <StatsWindowCaption
        window={{ ...base, from: `${year}-03-01`, start: `${year}-03-01T00:00:00.000Z` }}
        dataSince={`${year}-02-01T08:00:00.000Z`}
      />,
    );
    expect(screen.queryByText(/No data before/)).not.toBeInTheDocument();
    rerender(
      <StatsWindowCaption
        window={{ ...base, from: `${year}-03-01`, start: `${year}-03-01T00:00:00.000Z` }}
        dataSince={null}
      />,
    );
    expect(screen.queryByText(/No data before/)).not.toBeInTheDocument();

    rerender(
      <StatsWindowCaption
        window={{
          ...base,
          kind: "custom",
          preset_days: null,
          days: 10,
          from: `${year}-01-01`,
          to: `${year}-01-10`,
          ends_now: false,
        }}
        dataSince={null}
      />,
    );
    expect(screen.getByText("Jan 1 – Jan 10")).toBeInTheDocument();
    rerender(
      <StatsWindowCaption
        window={{ ...base, days: 1, preset_days: 1, from: `${year}-03-01` }}
        dataSince={null}
      />,
    );
    expect(screen.getByText("1 day · Mar 1 00:00 UTC – now")).toBeInTheDocument();
  });
});
