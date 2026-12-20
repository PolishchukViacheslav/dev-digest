import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrMeta } from "@/lib/types";
import { renderWithProviders } from "@/test/utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/hooks", () => ({ usePrReviews: () => ({ data: undefined, isError: false }) }));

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
  it("is one link per PR, reached by Tab, plus the run picker and the findings counts", async () => {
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

    // The run picker sits right after the title, above the stretched link.
    await user.tab();
    expect(screen.getAllByRole("button", { name: "Run agents" })[0]).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("link", { name: /1 Critical, 1 Warning/ })).toHaveFocus();

    // A PR without findings has nothing but its title link and its picker.
    await user.tab();
    expect(screen.getByRole("link", { name: "Bump deps" })).toHaveFocus();
  });
});
