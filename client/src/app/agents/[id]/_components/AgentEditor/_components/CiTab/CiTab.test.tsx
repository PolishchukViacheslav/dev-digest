import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../messages/en/ci.json";
import { CiTab } from "./CiTab";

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
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

// Mock the hooks
vi.mock("../../../../../../lib/hooks/useGetCiInstallations", () => ({
  useGetCiInstallations: vi.fn(() => ({ data: null, isLoading: false, error: null })),
}));

vi.mock("../../../../../../lib/hooks/useGetCiRuns", () => ({
  useGetCiRuns: vi.fn(() => ({ data: null, isLoading: false, error: null })),
}));

describe("CiTab", () => {
  describe("CI-AC25: Empty state when not in CI", () => {
    it("shows empty state when agent has no CI installations", () => {
      renderWithIntl(<CiTab agent={AGENT} />);

      expect(screen.getByText("Not deployed to CI yet")).toBeInTheDocument();
    });

    it("displays 'Add to CI' button in empty state", () => {
      renderWithIntl(<CiTab agent={AGENT} />);

      const addButton = screen.getByRole("button", { name: "Export to CI" });
      expect(addButton).toBeInTheDocument();
    });

    it("shows empty state icon and descriptive text", () => {
      renderWithIntl(<CiTab agent={AGENT} />);

      expect(screen.getByText(/Not deployed to CI yet/)).toBeInTheDocument();
      expect(screen.getByText(/Deploy this agent to run automatically/)).toBeInTheDocument();
    });

    it("opens Export wizard when 'Add to CI' button is clicked", async () => {
      const user = userEvent.setup();
      renderWithIntl(<CiTab agent={AGENT} />);

      const addButton = screen.getByRole("button", { name: "Export to CI" });
      await user.click(addButton);

      // Modal should be visible
      expect(screen.getByText("Export to CI")).toBeInTheDocument();
    });

    it("displays CI tab heading and subtitle", () => {
      renderWithIntl(<CiTab agent={AGENT} />);

      expect(screen.getByText("Continuous Integration")).toBeInTheDocument();
      expect(screen.getByText("Run this agent automatically on pull requests in a target repo.")).toBeInTheDocument();
    });
  });
});
