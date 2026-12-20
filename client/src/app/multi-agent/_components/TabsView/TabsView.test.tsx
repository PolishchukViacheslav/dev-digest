import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { makeFinding, makeRun } from "../../fixtures";
import { TabsView } from "./TabsView";

afterEach(() => vi.unstubAllGlobals());

describe("TabsView", () => {
  it("shows one tab per agent and, for the chosen one, the summary, cost and full finding cards with the five actions", async () => {
    const run = makeRun();
    const onTrace = vi.fn();
    const decided = makeFinding("f1", { accepted_at: "2026-12-20T10:05:00.000Z" });
    const user = userEvent.setup();
    renderWithProviders(
      <TabsView
        columns={run.columns}
        agentOrder={["a1", "a2"]}
        findingsByRun={new Map([["r1", [decided]]])}
        prId="pr1"
        prNumber={482}
        repoFullName="acme/api"
        onTrace={onTrace}
      />,
    );

    // Expect: a tab per agent with its score; the first agent is open.
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(within(tabs[1]!).getByText("95")).toBeInTheDocument();
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Security summary")).toBeInTheDocument();
    expect(within(panel).getByText("8.2s · $0.06000")).toBeInTheDocument();

    // Expect: the full card (expanded on click) with Accept, Dismiss, Learn, Turn into eval case and Reply to author.
    await user.click(within(panel).getByRole("button", { name: /SQL injection/ }));
    for (const name of ["Accept", "Dismiss", "Learn", "Turn into eval case", "Reply to author"]) {
      expect(within(panel).getByRole("button", { name })).toBeInTheDocument();
    }
    expect(within(panel).getByRole("button", { name: "Learn" })).toBeEnabled();

    await user.click(within(panel).getByRole("button", { name: "View trace" }));
    expect(onTrace).toHaveBeenCalledWith("r1");

    // Expect: the other tab shows its own summary and no findings.
    await user.click(tabs[1]!);
    expect(screen.getByText("Style summary")).toBeInTheDocument();
    expect(screen.getByText("No findings for this agent.")).toBeInTheDocument();
  });
});
