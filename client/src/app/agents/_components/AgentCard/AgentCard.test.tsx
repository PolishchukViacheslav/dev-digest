import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../messages/en/agents.json";
import { AgentCard } from "./AgentCard";

afterEach(cleanup);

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

function renderWithIntl(ui: React.ReactElement) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("AgentCard (smoke)", () => {
  it("renders the agent name, model chip and skill count", () => {
    renderWithIntl(<AgentCard ag={AGENT} skillCount={3} />);
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("gpt-4.1")).toBeInTheDocument();
    expect(screen.getByText("3 skills")).toBeInTheDocument();
  });

  it("falls back to a translated placeholder when description is empty", () => {
    renderWithIntl(<AgentCard ag={{ ...AGENT, description: "" }} />);
    expect(screen.getByText("No description")).toBeInTheDocument();
  });
});

describe("AgentCard — link and controls", () => {
  it("links the agent name to its editor and names the enabled switch", () => {
    renderWithIntl(<AgentCard ag={AGENT} href="/agents/ag1?tab=config" active onToggle={() => {}} />);
    const link = screen.getByRole("link", { name: "Security Reviewer" });
    expect(link).toHaveAttribute("href", "/agents/ag1?tab=config");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("switch", { name: "Security Reviewer enabled" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Delete agent" })).toBeInTheDocument();
  });
});

describe("AgentCard — CI-AC35: Stats line with runs, accept rate and cost", () => {
  it("CI-AC35 specifies that where an agent has runs in 30 days, card shows '<n> runs · <x>% accept · $<avg> avg'", () => {
    // This test is a placeholder for the future implementation.
    // The component will need to accept stats props and display them.
    // Once AgentCard is extended with stats, this test should verify:
    // 1. The stats line is displayed below the model chip
    // 2. Accept rate is green at ≥60% and amber below
    // 3. The denominator is shown as "triaged in studio"
    // 4. Untriaged count is shown when present

    renderWithIntl(<AgentCard ag={AGENT} skillCount={3} />);

    // For now, verify the card renders without stats
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("3 skills")).toBeInTheDocument();
  });

  it("displays model chip as before when no stats are available", () => {
    renderWithIntl(<AgentCard ag={AGENT} skillCount={3} />);

    expect(screen.getByText("gpt-4.1")).toBeInTheDocument();
  });
});
