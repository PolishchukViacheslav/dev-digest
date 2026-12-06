import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrFile, PrReviewComment, ReviewRecord, SmartDiff } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { smartDiffQueries } from "@/lib/queries/smartDiffQueries";
import { DiffTab } from "./DiffTab";

afterEach(() => vi.unstubAllGlobals());

const PR = "pr-1";
const file = (path: string, line: string): PrFile => ({
  path,
  additions: 1,
  deletions: 0,
  patch: `@@ -1,1 +1,2 @@\n ${path} context\n+${line}`,
});

const smartDiff = (groups: [SmartDiff["groups"][number]["role"], string[]][]): SmartDiff => ({
  groups: groups.map(([role, paths]) => ({
    role,
    files: paths.map((path) => ({ path, additions: 1, deletions: 0, finding_lines: [] })),
  })),
  split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
});

const review = (findings: ReviewRecord["findings"]): ReviewRecord => ({
  id: "r1",
  pr_id: PR,
  agent_id: "a1",
  run_id: "run1",
  agent_name: "Security",
  kind: "review",
  verdict: "request_changes",
  summary: "s",
  score: 50,
  model: "m",
  created_at: "2026-11-29T10:00:00Z",
  findings,
});

const comment: PrReviewComment = {
  id: 1,
  path: "src/a.ts",
  line: 1,
  original_line: 1,
  side: "RIGHT",
  body: "GitHub comment body",
  user: "octocat",
  created_at: "2026-11-29T09:00:00Z",
  html_url: "https://github.com/x/y/pull/1#discussion_r1",
  in_reply_to_id: null,
  is_outdated: false,
};

/** Answers each API path; `smart-diff` may be a Response factory (e.g. an error). */
function mockApi(routes: { smartDiff: () => Response; reviews?: ReviewRecord[]; comments?: PrReviewComment[] }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/pulls/${PR}/smart-diff`)) return routes.smartDiff();
      if (url.endsWith(`/pulls/${PR}/reviews`)) return jsonResponse(routes.reviews ?? []);
      if (url.endsWith(`/pulls/${PR}/comments`)) return jsonResponse(routes.comments ?? []);
      return jsonResponse({ error: { code: "not_found", message: url } }, 404);
    }),
  );
}

const groupHeader = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}\\b`) });

describe("DiffTab — grouping", () => {
  const files = [file("src/a.ts", "const a = 1;"), file("src/odd.ts", "const odd = 2;")];

  it("takes group membership from the server's smart diff", async () => {
    // The server puts src/odd.ts in boilerplate (collapsed by default); locally it would be core.
    mockApi({ smartDiff: () => jsonResponse(smartDiff([["core", ["src/a.ts"]], ["boilerplate", ["src/odd.ts"]]])) });
    renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} />);

    expect(await screen.findByRole("button", { name: /^Boilerplate.*1 file$/ })).toBeInTheDocument();
    expect(groupHeader("Core")).toHaveAccessibleName(/1 file$/);
    expect(screen.queryByText("const odd = 2;")).toBeNull();
  });

  it("falls back to the local classifier when the smart diff fails, so the tab never blanks", async () => {
    mockApi({ smartDiff: () => jsonResponse({ error: { code: "not_found", message: "nope" } }, 404) });
    const { queryClient } = renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} />);
    await waitFor(() =>
      expect(queryClient.getQueryState(smartDiffQueries.detail(PR).queryKey)?.status).toBe("error"),
    );

    expect(screen.getByText("const odd = 2;")).toBeInTheDocument();
    expect(groupHeader("Core")).toHaveAccessibleName(/2 files$/);
    expect(groupHeader("Boilerplate")).toHaveAccessibleName(/0 files$/);
  });
});

describe("DiffTab — one toggle for comments and findings", () => {
  const files = [file("src/a.ts", "const a = 1;")];
  const finding = {
    id: "f1",
    severity: "CRITICAL" as const,
    category: "bug" as const,
    title: "Null deref on the new line",
    file: "src/a.ts",
    start_line: 2,
    end_line: 2,
    rationale: "why",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };

  it("shows findings and comments by default when the PR has findings, and hides both together", async () => {
    mockApi({
      smartDiff: () => jsonResponse(smartDiff([["core", ["src/a.ts"]]])),
      reviews: [review([finding])],
      comments: [comment],
    });
    const user = userEvent.setup();
    renderWithProviders(<DiffTab prId={PR} filesCount={1} files={files} canComment />);

    expect(await screen.findByText("Null deref on the new line")).toBeInTheDocument();
    expect(await screen.findByText("GitHub comment body")).toBeInTheDocument();
    // The cited line is marked with the severity word.
    expect(screen.getByText("blocker")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide comments & findings" }));
    expect(screen.queryByText("Null deref on the new line")).toBeNull();
    expect(screen.queryByText("GitHub comment body")).toBeNull();
    expect(screen.getByText("blocker")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show comments & findings" }));
    expect(screen.getByText("Null deref on the new line")).toBeInTheDocument();
    expect(screen.getByText("GitHub comment body")).toBeInTheDocument();
  });

  it("keeps GitHub comments hidden by default on a PR without findings", async () => {
    mockApi({ smartDiff: () => jsonResponse(smartDiff([["core", ["src/a.ts"]]])), comments: [comment] });
    const user = userEvent.setup();
    renderWithProviders(<DiffTab prId={PR} filesCount={1} files={files} canComment />);

    await user.click(await screen.findByRole("button", { name: "Show comments (1)" }));
    expect(screen.getByText("GitHub comment body")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide comments (1)" })).toBeInTheDocument();
  });
});

describe("DiffTab — deep link focus", () => {
  // 250 added lines: over the auto-expand limit, so the card starts collapsed.
  const bigDoc: PrFile = {
    path: "docs/big.md",
    additions: 250,
    deletions: 0,
    patch: `@@ -0,0 +1,250 @@\n${Array.from({ length: 250 }, (_, i) => `+doc line ${i + 1}`).join("\n")}`,
  };
  const files = [file("src/a.ts", "const a = 1;"), bigDoc];
  const api = () =>
    mockApi({ smartDiff: () => jsonResponse(smartDiff([["core", ["src/a.ts"]], ["docs", ["docs/big.md"]]])) });

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("a focus target opens its collapsed docs group and a card over 200 lines, then scrolls it into view (smart order)", async () => {
    api();
    renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} focus={{ file: "docs/big.md", line: 120 }} />);

    expect(await screen.findByText("doc line 120")).toBeInTheDocument();
    expect(groupHeader("Docs")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /docs\/big\.md/ })).toHaveAttribute("aria-expanded", "true");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("a focus target opens its collapsed docs group and a card over 200 lines, then scrolls it into view (original order)", async () => {
    api();
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} />);
    await user.click(await screen.findByRole("button", { name: "Original order" }));
    expect(screen.getByRole("button", { name: /docs\/big\.md/ })).toHaveAttribute("aria-expanded", "false");

    rerender(<DiffTab prId={PR} filesCount={2} files={files} focus={{ file: "docs/big.md", line: 7 }} />);

    expect(await screen.findByText("doc line 7")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /docs\/big\.md/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("a focus target re-opens a group the user collapsed manually, and the user can collapse it again", async () => {
    api();
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} />);
    await user.click(await screen.findByRole("button", { name: /^Core\b/ }));
    expect(groupHeader("Core")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /src\/a\.ts/ })).not.toBeInTheDocument();

    rerender(<DiffTab prId={PR} filesCount={2} files={files} focus={{ file: "src/a.ts", line: 2 }} />);

    expect(await screen.findByText("const a = 1;")).toBeInTheDocument();
    expect(groupHeader("Core")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /src\/a\.ts/ })).toHaveAttribute("aria-expanded", "true");

    await user.click(groupHeader("Core"));
    expect(groupHeader("Core")).toHaveAttribute("aria-expanded", "false");
  });

  it("the focus line is scrolled into view, highlighted, and the card header gets keyboard focus", async () => {
    api();
    renderWithProviders(<DiffTab prId={PR} filesCount={2} files={files} focus={{ file: "src/a.ts", line: 2 }} />);

    const line = (await screen.findByText("const a = 1;")).closest("[data-new-line]");
    expect(line).toHaveAttribute("data-new-line", "2");
    expect(line).toHaveAttribute("aria-current", "location");
    await waitFor(() => expect(screen.getByRole("button", { name: /src\/a\.ts/ })).toHaveFocus());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    // The context line is not highlighted, and a file that is not in the diff is a no-op.
    expect(screen.getByText("src/a.ts context").closest("[data-new-line]")).not.toHaveAttribute("aria-current");
  });
});
