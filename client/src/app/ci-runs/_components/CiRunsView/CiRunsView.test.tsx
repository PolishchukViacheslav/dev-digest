import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import ciMessages from "../../../../../messages/en/ci.json";

const messages = { ci: ciMessages };

// useRefreshCi is the only side effect the view starts: one shared, resettable double.
const refresh = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
import { CiRunsView } from "./CiRunsView";

beforeEach(() => {
  refresh.mutate.mockClear();
  refresh.isPending = false;
  router.push.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderWithIntl(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={messages}>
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
  useRefreshCi: () => refresh,
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => router,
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

    it("shows the 'Set up CI for an agent' call to action in the empty state and opens Agents", async () => {
      const user = userEvent.setup();
      renderWithIntl(<CiRunsView />);

      await user.click(screen.getByRole("button", { name: "Set up CI for an agent" }));

      expect(router.push).toHaveBeenCalledWith("/agents");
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
      renderWithIntl(<CiRunsView />);

      expect(refresh.mutate).toHaveBeenCalledTimes(1);
    });

    it("refreshes again every 60 seconds while the page is visible", () => {
      vi.useFakeTimers();
      renderWithIntl(<CiRunsView />);
      expect(refresh.mutate).toHaveBeenCalledTimes(1);

      // Just under a minute: nothing new. At the minute: one more refresh. Bounded advance, no runAllTimers.
      vi.advanceTimersByTime(59_000);
      expect(refresh.mutate).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1_000);
      expect(refresh.mutate).toHaveBeenCalledTimes(2);
    });

    it("stops auto-refresh on unmount", () => {
      vi.useFakeTimers();
      const { unmount } = renderWithIntl(<CiRunsView />);
      unmount();

      vi.advanceTimersByTime(120_000);

      // Only the on-mount call: the interval was cleared.
      expect(refresh.mutate).toHaveBeenCalledTimes(1);
    });

    it("disables Refresh button while refreshing", () => {
      refresh.isPending = true;
      renderWithIntl(<CiRunsView />);

      const refreshBtn = screen.getByRole("button", { name: /Refreshing/ });
      expect(refreshBtn).toBeDisabled();
    });
  });

  describe("User interactions", () => {
    it("calls refresh when Refresh button is clicked", async () => {
      const user = userEvent.setup();
      renderWithIntl(<CiRunsView />);

      // One call on mount, one more for the click.
      await user.click(screen.getByRole("button", { name: "Refresh" }));

      expect(refresh.mutate).toHaveBeenCalledTimes(2);
    });
  });
});
