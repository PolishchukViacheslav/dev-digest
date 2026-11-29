import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../../../../../../../lib/hooks/agents", () => ({
  useAgents: () => ({ data: [{ id: "a1", name: "Security", model: "gpt-4.1", enabled: true }] }),
}));

import { RunReviewDropdown } from "./RunReviewDropdown";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RunReviewDropdown", () => {
  it("renders the trigger label", () => {
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    expect(screen.getByText("Run Review")).toBeInTheDocument();
  });

  it("the menu works from the keyboard and Escape returns focus to the trigger", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const trigger = screen.getByRole("button", { name: "Run Review" });

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Run all enabled agents" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: /Security/ })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("a failed run request is reported once and still settles the caller", async () => {
    // An unhandled rejection here would fail the test run.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { code: "no_agents", message: "No enabled agents" } }, 400)),
    );
    const onRunStart = vi.fn();
    const onRunsStarted = vi.fn();
    const onRunSettled = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <RunReviewDropdown
        prId="pr1"
        onRunStart={onRunStart}
        onRunsStarted={onRunsStarted}
        onRunSettled={onRunSettled}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Run Review" }));
    await user.click(screen.getByRole("menuitem", { name: "Run all enabled agents" }));

    await waitFor(() => expect(onRunSettled).toHaveBeenCalledTimes(1));
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunsStarted).not.toHaveBeenCalled();
    expect(within(screen.getByRole("status")).getAllByText("No enabled agents")).toHaveLength(1);
  });
});
