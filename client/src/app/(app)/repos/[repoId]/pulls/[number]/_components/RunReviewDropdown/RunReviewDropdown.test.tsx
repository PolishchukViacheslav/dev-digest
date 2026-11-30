import { describe, it, expect, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@devdigest/shared";
import { agentQueries } from "@/lib/queries/agentQueries";
import { reviewQueries } from "@/lib/queries/reviewQueries";
import { runQueries } from "@/lib/queries/runQueries";
import { mockApi } from "@/test/mockApi";
import { jsonResponse, renderWithProviders } from "@/test/utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { RunReviewDropdown } from "./RunReviewDropdown";

const AGENT: Agent = {
  id: "a1",
  name: "Security",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

/** Renders the dropdown once the agent list has loaded, so the menu holds every item. */
async function renderLoaded(ui: React.ReactElement) {
  const result = renderWithProviders(ui);
  await waitFor(() =>
    expect(result.queryClient.getQueryState(agentQueries.list().queryKey)?.status).toBe("success"),
  );
  return result;
}

describe("RunReviewDropdown", () => {
  it("renders the trigger label", async () => {
    mockApi({ "GET /agents": [AGENT] });
    await renderLoaded(<RunReviewDropdown prId="pr1" />);
    expect(screen.getByText("Run Review")).toBeInTheDocument();
  });

  it("the menu works from the keyboard and Escape returns focus to the trigger", async () => {
    mockApi({ "GET /agents": [AGENT] });
    const user = userEvent.setup();
    await renderLoaded(<RunReviewDropdown prId="pr1" />);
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

  it("running one agent hands the new run ids up and refreshes the PR's runs and reviews", async () => {
    const calls = mockApi({
      "GET /agents": [AGENT],
      "POST /pulls/pr1/review": { runs: [{ run_id: "run-9", agent_id: "a1", agent_name: "Security" }] },
    });
    const onRunsStarted = vi.fn();
    const user = userEvent.setup();
    const { queryClient } = await renderLoaded(
      <RunReviewDropdown prId="pr1" onRunsStarted={onRunsStarted} />,
    );
    const keys = [
      runQueries.activeByPr("pr1").queryKey,
      runQueries.byPr("pr1").queryKey,
      reviewQueries.byPr("pr1").queryKey,
    ];
    for (const key of keys) queryClient.setQueryData(key, []);

    await user.click(screen.getByRole("button", { name: "Run Review" }));
    await user.click(screen.getByRole("menuitem", { name: /Security/ }));

    await waitFor(() => expect(onRunsStarted).toHaveBeenCalledWith(["run-9"]));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ agentId: "a1" });
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it("a failed run request is reported once and still settles the caller", async () => {
    // An unhandled rejection here would fail the test run.
    mockApi({
      "GET /agents": [AGENT],
      "POST /pulls/pr1/review": () =>
        jsonResponse({ error: { code: "no_agents", message: "No enabled agents" } }, 400),
    });
    const onRunStart = vi.fn();
    const onRunsStarted = vi.fn();
    const onRunSettled = vi.fn();
    const user = userEvent.setup();
    await renderLoaded(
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
