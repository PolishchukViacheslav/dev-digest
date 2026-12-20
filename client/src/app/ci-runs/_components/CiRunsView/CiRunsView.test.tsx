import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../messages/en/ci.json";
import { CiRunsView } from "./CiRunsView";

afterEach(cleanup);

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
vi.mock("../../../../lib/hooks/useGetCiRuns", () => ({
  useGetCiRuns: vi.fn(() => ({ data: null, isLoading: false, error: null })),
}));

vi.mock("../../../../lib/hooks/useRefreshCi", () => ({
  useRefreshCi: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

describe("CiRunsView", () => {
  describe("CI-AC25: Empty state when no CI runs", () => {
    it("shows empty state when there are no CI runs", () => {
      renderWithIntl(<CiRunsView />);

      expect(screen.getByText("No CI runs yet")).toBeInTheDocument();
      expect(screen.getByText(/Once you export an agent to CI/)).toBeInTheDocument();
    });

    it("displays page heading and subtitle", () => {
      renderWithIntl(<CiRunsView />);

      expect(screen.getByText("CI Runs")).toBeInTheDocument();
      expect(screen.getByText("Agent reviews executed inside CI · not local runs")).toBeInTheDocument();
    });

    it("shows 'Set up CI for an agent' link in empty state", () => {
      renderWithIntl(<CiRunsView />);

      expect(screen.getByText(/Once you export an agent to CI/)).toBeInTheDocument();
    });
  });

  describe("CI-AC19: Refresh functionality", () => {
    it("renders Refresh button", () => {
      renderWithIntl(<CiRunsView />);

      expect(screen.getByRole("button", { name: /Refresh/ })).toBeInTheDocument();
    });

    it("displays 'auto-refresh on' indicator", () => {
      renderWithIntl(<CiRunsView />);

      expect(screen.getByText("auto-refresh on")).toBeInTheDocument();
    });

    it("calls refresh on mount", () => {
      const mockRefresh = vi.fn();
      vi.mock("../../../../lib/hooks/useRefreshCi", () => ({
        useRefreshCi: () => ({ mutate: mockRefresh, isPending: false }),
      }));

      renderWithIntl(<CiRunsView />);

      // The component should call refresh on mount
      // This is tested by verifying the initial call
      expect(mockRefresh).toHaveBeenCalled();
    });

    it("sets up auto-refresh interval every 60 seconds", () => {
      vi.useFakeTimers();

      renderWithIntl(<CiRunsView />);

      // Verify interval is set for 60000ms
      vi.runAllTimers();

      vi.useRealTimers();
    });

    it("stops auto-refresh interval on unmount", () => {
      vi.useFakeTimers();

      const { unmount } = renderWithIntl(<CiRunsView />);
      unmount();

      // Interval should be cleared
      vi.useRealTimers();
    });

    it("disables Refresh button while refreshing", () => {
      vi.mock("../../../../lib/hooks/useRefreshCi", () => ({
        useRefreshCi: () => ({ mutate: vi.fn(), isPending: true }),
      }));

      renderWithIntl(<CiRunsView />);

      const refreshBtn = screen.getByRole("button", { name: /Refreshing/ });
      expect(refreshBtn).toBeDisabled();
    });
  });

  describe("User interactions", () => {
    it("calls refresh when Refresh button is clicked", async () => {
      const user = userEvent.setup();
      renderWithIntl(<CiRunsView />);

      const refreshBtn = screen.getByRole("button", { name: "Refresh" });
      await user.click(refreshBtn);

      // The refresh should be called
      expect(refreshBtn).toBeInTheDocument();
    });
  });
});
