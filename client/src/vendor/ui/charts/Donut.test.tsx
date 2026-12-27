import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Donut } from "./Donut";

const SEGMENTS = [
  { label: "Security", value: 3, color: "var(--crit)" },
  { label: "Bug", value: 1, color: "var(--warn)" },
];

describe("Donut", () => {
  it("renders the centre total next to the legend, and nothing extra without a centre", () => {
    const { rerender } = render(<Donut segments={SEGMENTS} center={<strong>$4.00</strong>} />);

    expect(screen.getByText("$4.00")).toBeInTheDocument();
    expect(screen.getByText("Security")).toBeInTheDocument();

    // additive: without `center` the ring stays empty
    rerender(<Donut segments={SEGMENTS} />);
    expect(screen.queryByText("$4.00")).not.toBeInTheDocument();
    expect(screen.getByText("Bug")).toBeInTheDocument();
  });
});
