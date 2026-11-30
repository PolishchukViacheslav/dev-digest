import { describe, it, expect, beforeEach, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrMeta, Repo } from "@devdigest/shared";
import { RepoProvider } from "@/lib/RepoProvider";
import { mockApi } from "@/test/mockApi";
import { jsonResponse, renderWithProviders } from "@/test/utils";

// In the app, Next re-renders useSearchParams() readers when the History API changes the URL; this
// mock reads the URL on each render, so a test re-renders after the view writes a filter to it.
vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { PullsView } from "./PullsView";

function pr(number: number, title: string, status: PrMeta["status"], updated_at: string): PrMeta {
  return {
    id: `pr-${number}`,
    number,
    title,
    author: "dev",
    branch: `feature/${number}`,
    base: "main",
    head_sha: "abc1234",
    additions: 10,
    deletions: 2,
    files_count: 1,
    status,
    updated_at,
  };
}

const PULLS: PrMeta[] = [
  pr(490, "Fix flaky rate test", "needs_review", "2026-11-28T09:00:00Z"),
  pr(482, "Add rate limiting to public API endpoints", "needs_review", "2026-11-29T09:00:00Z"),
  pr(483, "Bump dependencies", "reviewed", "2026-11-29T08:00:00Z"),
  pr(491, "Old stale branch", "stale", "2026-11-01T09:00:00Z"),
  pr(470, "Release 1.2", "merged", "2026-10-01T09:00:00Z"),
];

/** PR titles in the table, top to bottom (each row's title is its link). */
const titles = () => screen.queryAllByRole("link").map((a) => a.textContent);

beforeEach(() => {
  window.history.replaceState(null, "", "/repos/repo-1/pulls");
});

describe("PullsView", () => {
  it("opens on 'Needs review', newest first; a status chip writes ?status= and the list follows the URL", async () => {
    mockApi({ "GET /repos/repo-1/pulls": PULLS });
    const user = userEvent.setup();
    // A new element each time: re-rendering the same one would bail out.
    const view = () => <PullsView repoId="repo-1" />;
    const { rerender } = renderWithProviders(view());

    expect(await screen.findByText("4 open · 2 need review")).toBeInTheDocument();
    expect(titles()).toEqual(["Add rate limiting to public API endpoints", "Fix flaky rate test"]);
    expect(screen.getByRole("button", { name: "Needs review", pressed: true })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All", pressed: false }));
    expect(window.location.search).toBe("?status=all");
    rerender(view());
    expect(titles()).toEqual([
      "Add rate limiting to public API endpoints",
      "Bump dependencies",
      "Fix flaky rate test",
      "Old stale branch",
      "Release 1.2",
    ]);

    await user.click(screen.getByRole("button", { name: "Reviewed" }));
    rerender(view());
    expect(titles()).toEqual(["Bump dependencies"]);
  });

  it("filters by title or number as you type, sorts oldest first, and keeps both in the URL", async () => {
    window.history.replaceState(null, "", "/repos/repo-1/pulls?status=all");
    mockApi({ "GET /repos/repo-1/pulls": PULLS });
    const user = userEvent.setup();
    // A new element each time: re-rendering the same one would bail out.
    const view = () => <PullsView repoId="repo-1" />;
    const { rerender } = renderWithProviders(view());
    await screen.findByText("Release 1.2");
    const filter = screen.getByRole("textbox", { name: "Filter pull requests by title or number" });

    await user.type(filter, "rate");
    expect(titles()).toEqual(["Add rate limiting to public API endpoints", "Fix flaky rate test"]);
    expect(new URLSearchParams(window.location.search).get("q")).toBe("rate");

    await user.selectOptions(screen.getByRole("combobox", { name: "Sort order" }), "oldest");
    expect(new URLSearchParams(window.location.search).get("sort")).toBe("oldest");
    rerender(view());
    expect(titles()).toEqual(["Fix flaky rate test", "Add rate limiting to public API endpoints"]);

    await user.clear(filter);
    await user.type(filter, "491");
    expect(titles()).toEqual(["Old stale branch"]);

    await user.clear(filter);
    await user.type(filter, "no such pr");
    expect(titles()).toEqual([]);
    expect(screen.getByText("No pull requests")).toBeInTheDocument();
    // An empty box drops ?q= but keeps the rest of the view state.
    await user.clear(filter);
    expect(window.location.search).toBe("?status=all&sort=oldest");
  });

  it("a repo id that matches none of the user's repos shows 'No repo selected', not the list", async () => {
    window.history.replaceState(null, "", "/repos/gone/pulls");
    const repo: Repo = {
      id: "repo-1",
      workspace_id: "w1",
      owner: "acme",
      name: "payments-api",
      full_name: "acme/payments-api",
      default_branch: "main",
      clone_path: null,
      last_polled_at: null,
      created_by: null,
    };
    mockApi({
      "GET /repos": [repo],
      "GET /repos/gone/pulls": jsonResponse({ error: { code: "not_found", message: "Repo not found" } }, 404),
    });
    renderWithProviders(
      <RepoProvider>
        <PullsView repoId="gone" />
      </RepoProvider>,
    );

    expect(await screen.findByText("No repo selected")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add repository" })).toHaveAttribute("href", "/onboarding");
    expect(screen.queryByRole("heading", { name: "Pull Requests" })).toBeNull();
  });
});
