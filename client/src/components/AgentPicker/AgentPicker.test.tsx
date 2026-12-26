import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { AgentPicker } from "./AgentPicker";

function agent(id: string, name: string, enabled = true) {
  return {
    id,
    name,
    description: "",
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "",
    enabled,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
  };
}

/** Fake API: three agents (one disabled); only Security has run history. Returns the requested paths. */
function mockApi() {
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      if (path === "/agents") {
        return jsonResponse([agent("a1", "Security"), agent("a2", "Style"), agent("a3", "Legacy", false)]);
      }
      if (path === "/agent-estimates") {
        return jsonResponse([
          { agent_id: "a1", avg_duration_ms: 12400, avg_cost_usd: 0.01, sample_runs: 4 },
          { agent_id: "a2", avg_duration_ms: null, avg_cost_usd: null, sample_runs: 0 },
        ]);
      }
      return jsonResponse({}, 404);
    }),
  );
  return paths;
}

afterEach(() => vi.unstubAllGlobals());

describe("AgentPicker", () => {
  it("fetches only once opened, lists enabled agents checked with estimates, labels the button by selection and confirms the checked ids", async () => {
    const paths = mockApi();
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<AgentPicker onConfirm={onConfirm} />);

    // Closed: nothing is fetched.
    expect(paths).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Run Review" }));
    expect(await screen.findByRole("checkbox", { name: /Security/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Style/ })).toBeChecked();
    // Disabled agents are not offered.
    expect(screen.queryByRole("checkbox", { name: /Legacy/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("~12s")).toBeInTheDocument());
    expect(screen.getByText("no history")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configure agents…" })).toHaveAttribute("href", "/agents");

    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Style/ }));
    expect(screen.getByRole("button", { name: "Run Security" })).toBeInTheDocument();
    // One toggling link: "Select all" while something is unchecked, "Clear" once everything is checked.
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select all" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("button", { name: "Select an agent" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("checkbox", { name: /Security/ }));

    await user.click(screen.getByRole("button", { name: "Run Style" }));
    expect(onConfirm).toHaveBeenCalledWith(["a2"]);
    // Confirming closes the panel.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger, and on an outside click", async () => {
    mockApi();
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <AgentPicker onConfirm={vi.fn()} />
        <p>elsewhere</p>
      </>,
    );
    const trigger = screen.getByRole("button", { name: "Run Review" });

    await user.click(trigger);
    expect(await screen.findByRole("dialog", { name: "Pick agents to run" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByText("elsewhere"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
