import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { StatsWindowPicker } from "./StatsWindowPicker";

describe("StatsWindowPicker", () => {
  it("offers 1, 7, 30, 90 days and Custom range with labelled From/To, Apply and Cancel, the active choice checked and named on the button", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    renderWithProviders(<StatsWindowPicker window={{ days: 30 }} onApply={onApply} />);

    const trigger = screen.getByRole("button", { name: "Period: 30 days" });
    await user.click(trigger);
    for (const name of ["1 day", "7 days", "90 days", "Custom range"]) {
      expect(screen.getByRole("menuitemradio", { name })).toHaveAttribute("aria-checked", "false");
    }
    expect(screen.getByRole("menuitemradio", { name: "30 days" })).toHaveAttribute("aria-checked", "true");

    // a preset applies at once and closes the panel
    await user.click(screen.getByRole("menuitemradio", { name: "7 days" }));
    expect(onApply).toHaveBeenCalledWith({ days: 7 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // custom range: labelled fields, Apply and Cancel
    await user.click(trigger);
    await user.click(screen.getByRole("menuitemradio", { name: "Custom range" }));
    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    expect(from).toHaveAttribute("type", "date");
    fireEvent.change(from, { target: { value: "2026-12-01" } });
    fireEvent.change(to, { target: { value: "2026-12-10" } });
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenLastCalledWith({ from: "2026-12-01", to: "2026-12-10" });

    await user.click(trigger);
    await user.click(screen.getByRole("menuitemradio", { name: "Custom range" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names a custom range on the button and checks Custom range", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <StatsWindowPicker window={{ from: "2026-12-01", to: "2026-12-10" }} onApply={vi.fn()} />,
    );
    await user.click(screen.getByRole("button", { name: "Period: Dec 1 – Dec 10" }));
    expect(screen.getByRole("menuitemradio", { name: "Custom range" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("names the broken rule next to the fields and disables Apply", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    renderWithProviders(
      <StatsWindowPicker
        window={{ days: 30 }}
        onApply={onApply}
        open
        initialView="custom"
        onOpenChange={vi.fn()}
      />,
    );
    const from = await screen.findByLabelText("From");
    const to = screen.getByLabelText("To");
    const apply = screen.getByRole("button", { name: "Apply" });
    expect(apply).toBeEnabled();

    fireEvent.change(from, { target: { value: "2026-12-10" } });
    fireEvent.change(to, { target: { value: "2026-12-01" } });
    expect(screen.getByText("To is before From")).toBeInTheDocument();
    expect(from).toHaveAccessibleDescription("To is before From");
    expect(apply).toBeDisabled();

    fireEvent.change(to, { target: { value: "2999-01-01" } });
    expect(screen.getByText("To is after today (UTC)")).toBeInTheDocument();
    fireEvent.change(from, { target: { value: "2020-01-01" } });
    fireEvent.change(to, { target: { value: "2026-12-01" } });
    expect(screen.getByText("A range can cover at most 366 days")).toBeInTheDocument();
    fireEvent.change(from, { target: { value: "" } });
    expect(screen.getByText("Enter a real date as YYYY-MM-DD")).toBeInTheDocument();
    await user.click(apply);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StatsWindowPicker window={{ days: 30 }} onApply={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "Period: 30 days" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
