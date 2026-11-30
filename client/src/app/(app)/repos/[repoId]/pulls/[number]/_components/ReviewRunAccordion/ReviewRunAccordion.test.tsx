import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReviewRecord } from "@devdigest/shared";
import { reviewQueries } from "@/lib/queries/reviewQueries";
import { mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
import { ReviewRunAccordion } from "./ReviewRunAccordion";

afterEach(() => {
  vi.restoreAllMocks();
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
    // Opening the run mounts its findings panel, which loads the PR (for GitHub file links).
    const calls = mockApi({ "GET /pulls/pr1": { id: "pr1", head_sha: "abc1234" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    renderWithProviders(<ReviewRunAccordion review={REVIEW} prId="pr1" />);
    const toggle = screen.getByRole("button", {
      name: /Security Reviewer.*request changes.*0 findings/,
      expanded: false,
    });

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
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("a confirmed delete removes the run on the server and refreshes the PR's reviews", async () => {
    const calls = mockApi({ "DELETE /reviews/rv1": { ok: true } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<ReviewRunAccordion review={REVIEW} prId="pr1" />);
    const reviews = reviewQueries.byPr("pr1").queryKey;
    queryClient.setQueryData(reviews, [REVIEW]);

    await user.click(screen.getByRole("button", { name: "Delete this review run" }));

    await waitFor(() => expect(queryClient.getQueryState(reviews)?.isInvalidated).toBe(true));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["DELETE /reviews/rv1"]);
  });
});
