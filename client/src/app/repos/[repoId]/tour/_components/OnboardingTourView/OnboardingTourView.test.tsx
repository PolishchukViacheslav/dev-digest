import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OnboardingSkeletonReason, OnboardingTour, OnboardingTourState } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { OnboardingTourView } from "./OnboardingTourView";

afterEach(() => vi.unstubAllGlobals());

const REPO = "r1";
const OLD_SHA = "aaaaaaa1111111111111111111111111111111aa";
const NEW_SHA = "bbbbbbb2222222222222222222222222222222bb";

const tour = (over: Partial<OnboardingTour> = {}): OnboardingTour => ({
  sections: [],
  indexed_sha: OLD_SHA,
  files_indexed: 12450,
  generated_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  mode: "model",
  skeleton_reason: null,
  provider: "openai",
  model: "gpt-test",
  ...over,
});

const skeleton = (reason: OnboardingSkeletonReason) =>
  tour({ mode: "skeleton", skeleton_reason: reason, provider: null, model: null });

const state = (t: OnboardingTour | null, over: Partial<OnboardingTourState> = {}): OnboardingTourState => ({
  repo_id: REPO,
  current_indexed_sha: t?.indexed_sha ?? OLD_SHA,
  stale: false,
  tour: t,
  not_replaced_reason: null,
  ...over,
});

interface Server {
  get: OnboardingTourState;
  post: () => Promise<Response> | Response;
  posts: number;
  resyncs: number;
}

function stub(init: Partial<Server> = {}): Server {
  const server: Server = {
    get: state(null),
    post: () => jsonResponse(server.get),
    posts: 0,
    resyncs: 0,
    ...init,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      const method = init?.method ?? "GET";
      if (u.pathname === `/repos/${REPO}/onboarding`) {
        if (method === "POST") {
          server.posts += 1;
          return server.post();
        }
        return jsonResponse(server.get);
      }
      if (u.pathname === `/repos/${REPO}/resync`) {
        server.resyncs += 1;
        return jsonResponse({ status: "queued" });
      }
      if (u.pathname === "/settings") return jsonResponse({ feature_models: {} });
      return jsonResponse({ error: { message: "nope" } }, 404);
    }),
  );
  return server;
}

const view = () => renderWithProviders(<OnboardingTourView repoId={REPO} repoName="payments-api" />);

describe("OnboardingTourView", () => {
  it("tour null → Generate onboarding tour and the five-section line; Generate shows the new tour without a reload", async () => {
    const server = stub();
    view();
    expect(await screen.findByText(/architecture overview, critical paths/)).toBeInTheDocument();
    server.get = state(tour());
    await userEvent.click(screen.getByRole("button", { name: "Generate onboarding tour" }));
    expect(
      await screen.findByText("Generated from index of 12,450 files · last refreshed 2 hours ago"),
    ).toBeInTheDocument();
    expect(server.posts).toBe(1);
  });

  it("stored tour → header, meta, Regenerate and the five sections", async () => {
    stub({ get: state(tour()) });
    view();
    expect(await screen.findByRole("heading", { name: "Onboarding for payments-api" })).toBeInTheDocument();
    expect(
      screen.getByText("Generated from index of 12,450 files · last refreshed 2 hours ago"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
    expect(within(screen.getByRole("list", { name: "Sections" })).getAllByRole("listitem")).toHaveLength(5);
  });

  it("each skeleton reason shows its status line; index reasons offer Resync; model_not_configured links /settings/models naming the provider", async () => {
    const lines: Record<OnboardingSkeletonReason, string> = {
      clone_missing: "the repository clone is missing",
      index_missing: "Index incomplete",
      index_incomplete: "Index incomplete",
      model_not_configured: "no API key for the currently configured provider \\(openrouter\\)",
      input_over_budget: "facts exceed the input budget",
      model_failed: "the model request failed",
      model_invalid_output: "the model returned an invalid answer",
    };
    for (const [reason, line] of Object.entries(lines) as [OnboardingSkeletonReason, string][]) {
      const server = stub({ get: state(skeleton(reason)) });
      view();
      // the status line, not the first-tasks empty note that repeats the short reason
      expect(
        await screen.findByText(new RegExp(`^(Generated without the model: )?${line}`)),
      ).toBeInTheDocument();
      const resync = screen.queryByRole("button", { name: "Resync" });
      if (reason.startsWith("index_")) {
        await userEvent.click(resync as HTMLElement);
        await waitFor(() => expect(server.resyncs).toBe(1));
      } else {
        expect(resync).toBeNull();
      }
      if (reason === "model_not_configured") {
        expect(screen.getByRole("link", { name: /Feature Models/ })).toHaveAttribute(
          "href",
          "/settings/models",
        );
      }
      cleanup();
    }
  });

  it("not_replaced_reason keeps the tour and shows the notice with Retry", async () => {
    stub({ get: state(tour(), { not_replaced_reason: "model_failed" }) });
    view();
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("the model request failed");
    expect(within(notice).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Sections" })).toBeInTheDocument();
  });

  it("stale shows both short SHAs", async () => {
    stub({ get: state(tour(), { stale: true, current_indexed_sha: NEW_SHA }) });
    view();
    expect(await screen.findByText(/aaaaaaa.*bbbbbbb/)).toBeInTheDocument();
  });

  it("a failed Generate shows an alert with Retry and keeps the shown tour", async () => {
    stub({ get: state(tour()), post: () => jsonResponse({ error: { message: "boom" } }, 500) });
    view();
    await userEvent.click(await screen.findByRole("button", { name: "Regenerate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.getByRole("list", { name: "Sections" })).toBeInTheDocument();
  });

  it("Generate and Regenerate are disabled and the area is aria-busy while pending, also after remount", async () => {
    let release: (r: Response) => void = () => {};
    const server = stub({ get: state(tour()) });
    server.post = () => new Promise<Response>((resolve) => (release = resolve));
    const first = view();
    await userEvent.click(await screen.findByRole("button", { name: "Regenerate" }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Onboarding Tour" })).toHaveAttribute("aria-busy", "true"),
    );
    expect(screen.getByRole("button", { name: /Regenerate/ })).toBeDisabled();

    // remount against the same query client: the pending mutation is still seen
    first.unmount();
    renderWithProviders(<OnboardingTourView repoId={REPO} repoName="payments-api" />, {
      queryClient: first.queryClient,
    });
    expect(await screen.findByRole("region", { name: "Onboarding Tour" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByRole("button", { name: /Regenerate/ })).toBeDisabled();
    release(jsonResponse(server.get));
  });
});
