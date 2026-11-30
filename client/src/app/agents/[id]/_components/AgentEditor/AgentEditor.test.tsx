import { describe, it, expect, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@devdigest/shared";
import { agentQueries } from "@/lib/queries/agentQueries";
import { type ApiCall, mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
import messages from "../../../../../../messages/en/agents.json";
import { AgentEditor } from "./AgentEditor";

let calls: ApiCall[] = [];
beforeEach(() => {
  calls = mockApi({
    "GET /providers/openai/models": [{ id: "gpt-4.1", provider: "openai" }],
    "GET /providers/anthropic/models": [{ id: "claude-sonnet", provider: "anthropic" }],
    // The server answers with the saved agent (a new version).
    "PUT /agents/ag1": ({ body }: ApiCall) => ({ ...AGENT, ...(body as Partial<Agent>), version: 2 }),
  });
});

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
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

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });
});

describe("Agent Editor — Config form", () => {
  it("opening another agent shows that agent's values, not the previous draft", async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    const name = screen.getByDisplayValue("Security Reviewer");
    await user.clear(name);
    await user.type(name, "Unsaved draft");

    rerender(<AgentEditor agent={{ ...AGENT, id: "ag2", name: "Style Reviewer" }} tab="config" onTab={() => {}} />);

    expect(screen.getByDisplayValue("Style Reviewer")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Unsaved draft")).toBeNull();
  });

  it("changing the provider clears the model, and Save waits for a new one", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByRole("button", { name: "Save agent" })).toBeEnabled();

    await user.selectOptions(screen.getByDisplayValue("openai"), "anthropic");

    expect(screen.getByText(messages.config.modelSearch)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save agent" })).toBeDisabled();
  });
});

describe("Agent Editor — Save", () => {
  it("saves the edited fields, keeps the saved agent in the cache and confirms with a toast", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    const name = screen.getByDisplayValue("Security Reviewer");
    await user.clear(name);
    await user.type(name, "Secrets Reviewer");

    await user.click(screen.getByRole("button", { name: "Save agent" }));

    expect(await within(screen.getByRole("status")).findByText(/v2/)).toBeInTheDocument();
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({ name: "Secrets Reviewer", provider: "openai", model: "gpt-4.1" });
    await waitFor(() =>
      expect(queryClient.getQueryData(agentQueries.detail("ag1").queryKey)?.name).toBe("Secrets Reviewer"),
    );
  });
});
