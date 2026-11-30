import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, fireEvent, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord, ReviewRecord, Severity } from "@devdigest/shared";
import type { PrMeta } from "@/lib/types";
import { reviewQueries } from "@/lib/queries/reviewQueries";
import { mockApi } from "@/test/mockApi";
import { createTestQueryClient, renderWithProviders } from "@/test/utils";
import messages from "../../../../../../../messages/en/prReview.json";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

import { PRFindings } from "./PRFindings";
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS } from "./constants";

function pr(o: Partial<PrMeta> = {}): PrMeta {
  return {
    id: "pr-1",
    number: 12,
    title: "Analytics dashboard",
    author: "dev",
    branch: "feature/x",
    base: "main",
    head_sha: "abc",
    additions: 700,
    deletions: 116,
    files_count: 9,
    status: "reviewed",
    score: null,
    findings_critical: null,
    findings_warning: null,
    findings_suggestion: null,
    ...o,
  };
}

function finding(id: string, severity: Severity, title: string): FindingRecord {
  return {
    id,
    severity,
    category: "security",
    title,
    file: "lib/analytics.router.ts",
    start_line: 19,
    end_line: 19,
    rationale: `Rationale for ${title}.`,
    suggestion: null,
    confidence: 0.95,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "rv-new",
    accepted_at: null,
    dismissed_at: null,
  };
}

function review(id: string, findings: FindingRecord[]): ReviewRecord {
  return {
    id,
    pr_id: "pr-1",
    agent_id: "a1",
    run_id: `run-${id}`,
    kind: "review",
    verdict: "request_changes",
    summary: null,
    score: 17,
    model: "m",
    created_at: "2026-11-22T10:00:00.000Z",
    findings,
  };
}

// Newest first, as GET /pulls/:id/reviews returns them: only the first review counts.
const REVIEWS: ReviewRecord[] = [
  review("rv-new", [
    finding("w1", "WARNING", "Missing await on bulk update"),
    finding("c1", "CRITICAL", "SQL injection via sort param"),
    finding("w2", "WARNING", "Unbounded page size"),
  ]),
  review("rv-old", [finding("old", "CRITICAL", "Finding from an older review")]),
];

const REVIEWED = pr({ score: 17, findings_critical: 1, findings_warning: 2, findings_suggestion: 0 });

/**
 * Renders the cell. `reviews` are already in the cache (fetched by an earlier hover), so the
 * fake-timer tests need no network; without them, a hover has to fetch (and mockApi answers).
 */
function renderCell(p: PrMeta, reviews?: ReviewRecord[]) {
  const queryClient = createTestQueryClient();
  if (reviews) queryClient.setQueryData(reviewQueries.byPr("pr-1").queryKey, reviews);
  renderWithProviders(
    <>
      <a href="/before">Previous row</a>
      <PRFindings pr={p} repoId="repo-1" />
      <a href="/after">Next row</a>
    </>,
    { queryClient },
  );
}

const trigger = () => screen.getByRole("link", { name: /1 Critical, 2 Warning/ });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const hoverOpen = () => {
  fireEvent.mouseEnter(trigger());
  wait(HOVER_OPEN_DELAY_MS);
};

beforeEach(() => {
  vi.useFakeTimers();
  push.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PRFindings — counts", () => {
  it("shows an icon + count only for the severities the latest review found", () => {
    renderCell(pr({ score: 17, findings_critical: 1, findings_warning: 4, findings_suggestion: 0 }));
    const link = screen.getByRole("link", { name: /^1 Critical, 4 Warning/ });
    expect(link).toHaveTextContent("14");
    expect(link.querySelectorAll("svg")).toHaveLength(2);
    // Clicking the counts opens the PR, like the rest of the row.
    expect(link).toHaveAttribute("href", "/repos/repo-1/pulls/12");
  });

  it("lists all three levels in CRITICAL → WARNING → SUGGESTION order", () => {
    renderCell(pr({ score: 40, findings_critical: 1, findings_warning: 2, findings_suggestion: 3 }));
    expect(
      screen.getByRole("link", { name: /^1 Critical, 2 Warning, 3 Suggestion/ }),
    ).toHaveTextContent("123");
  });

  it("shows a dash for a PR that has never been reviewed (null counts)", () => {
    renderCell(pr());
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Critical|Warning|Suggestion/ })).toBeNull();
  });

  it("shows a dash when the review found nothing", () => {
    renderCell(pr({ score: 100, findings_critical: 0, findings_warning: 0, findings_suggestion: 0 }));
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("PRFindings — hover popover", () => {
  it("does not load anything until hovered", () => {
    const calls = mockApi({ "GET /pulls/pr-1/reviews": () => new Promise(() => {}) });
    renderCell(REVIEWED);
    expect(calls).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();

    hoverOpen();
    expect(calls.map((c) => c.path)).toEqual(["/pulls/pr-1/reviews"]);
  });

  it("hover opens the latest review's findings, most severe first", () => {
    renderCell(REVIEWED, REVIEWS);
    hoverOpen();
    const dialog = screen.getByRole("dialog", { name: "3 findings in the latest review" });
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    const titles = [...dialog.querySelectorAll("button")].map((b) => b.textContent);
    expect(titles[0]).toContain("SQL injection via sort param");
    expect(dialog).not.toHaveTextContent("Finding from an older review");
  });

  it("a pointer passing over the cell (shorter than the open delay) opens nothing", () => {
    const calls = mockApi({ "GET /pulls/pr-1/reviews": REVIEWS });
    renderCell(REVIEWED);
    fireEvent.mouseEnter(trigger());
    wait(HOVER_OPEN_DELAY_MS - 50);
    fireEvent.mouseLeave(trigger());
    wait(HOVER_OPEN_DELAY_MS + HOVER_CLOSE_DELAY_MS);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("stays open while the pointer moves from the icons onto the card, closes after leaving it", () => {
    renderCell(REVIEWED, REVIEWS);
    hoverOpen();
    fireEvent.mouseLeave(trigger());
    fireEvent.mouseEnter(screen.getByRole("dialog"));
    wait(HOVER_CLOSE_DELAY_MS * 2);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.mouseLeave(screen.getByRole("dialog"));
    wait(HOVER_CLOSE_DELAY_MS);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a loading line while the reviews are being fetched", () => {
    mockApi({ "GET /pulls/pr-1/reviews": () => new Promise(() => {}) });
    renderCell(REVIEWED);
    hoverOpen();
    expect(screen.getByRole("dialog", { name: "3 findings in the latest review" })).toHaveTextContent(
      "Loading findings…",
    );
  });

  it("says so when the reviews loaded but hold no findings (stale row counts), instead of loading forever", () => {
    renderCell(REVIEWED, []);
    hoverOpen();
    const dialog = screen.getByRole("dialog", { name: "0 findings in the latest review" });
    expect(dialog).toHaveTextContent(messages.list.findingsPopover.empty);
    expect(dialog).not.toHaveTextContent(messages.list.findingsPopover.loading);
  });

  it("clicking a finding opens the PR on its Findings tab", () => {
    renderCell(REVIEWED, REVIEWS);
    hoverOpen();
    fireEvent.click(screen.getByText("SQL injection via sort param"));
    expect(push).toHaveBeenCalledWith("/repos/repo-1/pulls/12?tab=findings");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape closes the popover", () => {
    renderCell(REVIEWED, REVIEWS);
    hoverOpen();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("PRFindings — keyboard", () => {
  // Real timers: user-event's keyboard and focus handling waits on them.
  beforeEach(() => vi.useRealTimers());

  it("Tab onto the counts opens the card, Tab moves into it, Escape closes it and returns to the counts", async () => {
    mockApi({ "GET /pulls/pr-1/reviews": REVIEWS });
    const user = userEvent.setup();
    renderCell(REVIEWED);

    screen.getByRole("link", { name: "Previous row" }).focus();
    await user.tab();
    expect(trigger()).toHaveFocus();
    const dialog = await screen.findByRole("dialog", { name: "3 findings in the latest review" });
    await screen.findByText("SQL injection via sort param");

    // The card follows the counts in the Tab order and stays open while focus is inside.
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent("SQL injection via sort param");
    await new Promise((r) => setTimeout(r, HOVER_CLOSE_DELAY_MS * 2));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger()).toHaveFocus();
    // Focus returning to the counts doesn't reopen the card.
    await new Promise((r) => setTimeout(r, HOVER_OPEN_DELAY_MS));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab past the card closes it", async () => {
    mockApi({ "GET /pulls/pr-1/reviews": REVIEWS });
    const user = userEvent.setup();
    renderCell(REVIEWED);
    act(() => trigger().focus());
    await screen.findByText("SQL injection via sort param");

    for (let i = 0; i < 4; i++) await user.tab(); // 3 findings, then the next row's link
    expect(screen.getByRole("link", { name: "Next row" })).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
