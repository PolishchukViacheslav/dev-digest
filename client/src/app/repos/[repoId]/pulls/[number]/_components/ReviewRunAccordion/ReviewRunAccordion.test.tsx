import { describe, it, expect, afterEach, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReviewRecord } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useDeleteReview: () => ({ mutate, isPending: false }),
  useFindingAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { ReviewRunAccordion } from "./ReviewRunAccordion";

afterEach(() => {
  vi.restoreAllMocks();
  mutate.mockClear();
});

const REVIEW: ReviewRecord = {
  id: "rv1",
  pr_id: "pr1",
  agent_id: "a1",
  agent_name: "Security Reviewer",
  run_id: "run-1",
  kind: "review",
  verdict: "request_changes",
  summary: "One blocker.",
  score: 40,
  model: "gpt-4.1",
  created_at: "2026-11-22T10:00:00.000Z",
  findings: [],
};

describe("ReviewRunAccordion", () => {
  it("toggles from the keyboard, and the delete button next to the toggle doesn't toggle it", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    renderWithProviders(<ReviewRunAccordion review={REVIEW} prId="pr1" />);
    const toggle = screen.getByRole("button", { name: /Security Reviewer.*request changes.*0 findings/, expanded: false });

    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.tab();
    expect(screen.getByRole("button", { name: "Delete this review run" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(mutate).not.toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});

describe("ReviewRunAccordion — multi-agent run link (AC20)", () => {
  it("links the review run of a multi-agent run to its results, and shows no link otherwise", () => {
    const first = renderWithProviders(<ReviewRunAccordion review={REVIEW} prId="pr1" multiRunId="mr1" />);
    expect(screen.getByRole("link", { name: "Multi-agent run" })).toHaveAttribute("href", "/multi-agent?run=mr1");
    first.unmount();

    renderWithProviders(<ReviewRunAccordion review={REVIEW} prId="pr1" />);
    expect(screen.queryByRole("link", { name: "Multi-agent run" })).not.toBeInTheDocument();
  });
});

