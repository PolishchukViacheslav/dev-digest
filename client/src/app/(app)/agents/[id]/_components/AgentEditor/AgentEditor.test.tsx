import { describe, it, expect, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent } from "@devdigest/shared";
import { agentQueries } from "@/lib/queries/agentQueries";
import { type ApiCall, mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
import messages from "@messages/en/agents.json";
import { AgentEditor } from "./AgentEditor";

let calls: ApiCall[] = [];
beforeEach(() => {
  calls = mockApi({
    "GET /providers/openai/models": [
      { id: "gpt-4.1", provider: "openai" },
      { id: "gpt-4.1-mini", provider: "openai" },
    ],
    "GET /providers/anthropic/models": [{ id: "claude-sonnet", provider: "anthropic" }],
    // No OpenRouter key: listing its models fails, so the server answers an empty list.
    "GET /providers/openrouter/models": [],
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

describe("Agent Editor — Config form", () => {
  it("opening another agent shows that agent's values, not the previous draft", async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    const name = screen.getByDisplayValue("Security Reviewer");
    await user.clear(name);
    await user.type(name, "Unsaved draft");

    rerender(
      <AgentEditor agent={{ ...AGENT, id: "ag2", name: "Style Reviewer" }} tab="config" onTab={() => {}} />,
    );

    expect(screen.getByDisplayValue("Style Reviewer")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Unsaved draft")).toBeNull();
  });

  it("changing the provider clears the model, lists that provider's models, and Save waits for a pick", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByRole("button", { name: "Save agent" })).toBeEnabled();

    await user.selectOptions(screen.getByRole("combobox", { name: "Provider" }), "anthropic");

    expect(screen.getByText(messages.config.modelSearch)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save agent" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^Model/ }));
    await user.click(await screen.findByRole("button", { name: "claude-sonnet" }));
    expect(screen.getByRole("button", { name: "Save agent" })).toBeEnabled();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain("GET /providers/anthropic/models");
  });

  it("a provider with no models (no API key) says where to add the key", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(await screen.findByText(messages.config.modelHint)).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Provider" }), "openrouter");

    expect(
      await screen.findByText("No models loaded — set the openrouter API key in Settings → API Keys."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save agent" })).toBeDisabled();
  });
});

describe("Agent Editor — Save", () => {
  it("sends every field of the form, keeps the saved agent in the cache and confirms with the new version", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    const replace = async (name: string, value: string) => {
      const field = screen.getByRole("textbox", { name });
      await user.clear(field);
      await user.type(field, value);
    };
    await replace("Name", "Secrets Reviewer");
    await replace("Description", "Finds leaked keys");
    await replace("System prompt", "Look for secrets.");
    await user.click(screen.getByRole("button", { name: /^Model/ }));
    await user.click(await screen.findByRole("button", { name: "gpt-4.1-mini" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Review strategy" }), "map-reduce");
    await user.selectOptions(screen.getByRole("combobox", { name: "CI gate" }), "warning");
    await user.click(screen.getByRole("switch", { name: "Repo intelligence" }));
    await user.click(screen.getByRole("switch", { name: "Enabled" }));

    await user.click(screen.getByRole("button", { name: "Save agent" }));

    expect(await within(screen.getByRole("status")).findByText("Agent saved (v2)")).toBeInTheDocument();
    expect(screen.getByText("Saved (v2)")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toEqual([
      {
        method: "PUT",
        path: "/agents/ag1",
        body: {
          name: "Secrets Reviewer",
          description: "Finds leaked keys",
          provider: "openai",
          model: "gpt-4.1-mini",
          system_prompt: "Look for secrets.",
          strategy: "map-reduce",
          ci_fail_on: "warning",
          repo_intel: false,
          enabled: false,
        },
      },
    ]);
    await waitFor(() =>
      expect(queryClient.getQueryData(agentQueries.detail("ag1").queryKey)).toMatchObject({
        name: "Secrets Reviewer",
        version: 2,
      }),
    );
  });
});
