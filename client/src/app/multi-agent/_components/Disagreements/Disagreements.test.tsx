import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { makeRun } from "../../fixtures";
import { Disagreements } from "./Disagreements";

describe("Disagreements", () => {
  it("lists a take per agent and Show only conflicts hides the unanimous groups", async () => {
    const run = makeRun();
    run.conflicts[0]!.takes.push({
      agent_id: "a3",
      persona: "Perf",
      verdict: "no_result",
      note: "",
      finding_ids: [],
    });
    const user = userEvent.setup();
    renderWithProviders(
      <Disagreements
        conflicts={run.conflicts}
        agentOrder={["a1", "a2", "a3"]}
        columnAgentIds={["a1", "a2", "a3"]}
      />,
    );

    // Expect: both groups, the flagged take with its title, then "did not flag" and "no result".
    expect(screen.getByRole("heading", { name: "Where agents disagree" })).toBeInTheDocument();
    expect(screen.getByText("src/db.ts:12-14")).toBeInTheDocument();
    expect(screen.getByText("src/api.ts:3")).toBeInTheDocument();
    // AC17: a flagged take reads as dot + the severity word (not an icon only); the take keeps its own title.
    expect(screen.getByText("CRITICAL")).toBeInTheDocument();
    expect(screen.getByText("SQL injection", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText("did not flag")).toBeInTheDocument();
    expect(screen.getByText("no result")).toBeInTheDocument();

    // Expect: off by default; switching it on hides the group where both agents said SUGGESTION.
    const toggle = screen.getByRole("switch", { name: "Show only conflicts" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(screen.queryByText("src/api.ts:3")).not.toBeInTheDocument();
    expect(screen.getByText("src/db.ts:12-14")).toBeInTheDocument();
  });
});
