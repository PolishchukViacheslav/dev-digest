import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrMeta } from "@devdigest/shared";
import { mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { PRRow } from "./PRRow";

const PR: PrMeta = {
  id: "pr-1",
  number: 482,
  title: "Add rate limiting to public API endpoints",
  author: "dev",
  branch: "feature/rate-limit",
  base: "main",
  head_sha: "abc",
  additions: 120,
  deletions: 8,
  files_count: 4,
  status: "reviewed",
  score: 62,
  findings_critical: 1,
  findings_warning: 1,
  findings_suggestion: 0,
};

describe("PRRow", () => {
  it("is one link per PR, reached by Tab, plus the findings counts", async () => {
    // Focus on the counts opens the findings card, which loads the PR's reviews.
    mockApi({ "GET /pulls/pr-1/reviews": () => new Promise(() => {}) });
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <PRRow pr={PR} repoId="repo-1" />
        <PRRow pr={{ ...PR, id: "pr-2", number: 483, title: "Bump deps", score: null, findings_critical: null }} repoId="repo-1" />
      </>,
    );

    await user.tab();
    const title = screen.getByRole("link", { name: "Add rate limiting to public API endpoints" });
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute("href", "/repos/repo-1/pulls/482");

    await user.tab();
    expect(screen.getByRole("link", { name: /1 Critical, 1 Warning/ })).toHaveFocus();

    // A PR without findings has nothing but its title link.
    await user.tab();
    expect(screen.getByRole("link", { name: "Bump deps" })).toHaveFocus();
  });
});
