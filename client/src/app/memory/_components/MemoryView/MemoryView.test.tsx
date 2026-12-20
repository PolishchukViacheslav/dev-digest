import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MemoryEntry, MemoryList } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { MemoryView } from "./MemoryView";

// A tiny URL store: router.replace writes it, useSearchParams reads it and re-renders on change.
const nav = vi.hoisted(() => ({ params: new URLSearchParams(), listeners: new Set<() => void>() }));

vi.mock("next/navigation", async () => {
  const React = await import("react");
  const subscribe = (listener: () => void) => {
    nav.listeners.add(listener);
    return () => nav.listeners.delete(listener);
  };
  return {
    useRouter: () => ({
      replace: (url: string) => {
        nav.params = new URLSearchParams(url.replace(/^\?/, ""));
        for (const l of nav.listeners) l();
      },
    }),
    useSearchParams: () => React.useSyncExternalStore(subscribe, () => nav.params, () => nav.params),
  };
});
vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function entry(id: string, over: Partial<MemoryEntry>): MemoryEntry {
  return {
    id,
    content: "text",
    scope: "repo",
    kind: "fact",
    confidence: 0.84,
    sources: [{ pr: 482, context: "raised during current review" }],
    repo_id: "repo1",
    repo_full_name: "acme/api",
    state: "active",
    created_at: "2026-05-01T10:00:00.000Z",
    updated_at: "2026-05-29T10:00:00.000Z",
    last_used_at: null,
    history: [],
    ...over,
  };
}

const LIST: MemoryList = {
  entries: [
    entry("m1", {
      content: "Do not flag **try/catch** around `JSON.parse` here.",
      kind: "learning",
      last_used_at: "2026-05-20T10:00:00.000Z",
      sources: [{ pr: 401, context: "a" }, { pr: 423, context: "b" }],
    }),
    entry("m2", { content: "Migrations ship in their own PR.", kind: "convention", scope: "team" }),
  ],
  counts: {
    scope: { repo: 1, global: 0, team: 1 },
    kind: { decision: 0, convention: 1, preference: 0, fact: 0, learning: 1 },
  },
  search_mode: "keyword",
  last_curated_at: "2026-05-29T10:00:00.000Z",
};

/** Fake API: every list request returns LIST; the requested `/memory…` URLs are recorded. */
function mockApi() {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      if (u.pathname === "/memory") {
        requests.push(`${u.pathname}${u.search}`);
        return jsonResponse(LIST);
      }
      return jsonResponse({}, 404);
    }),
  );
  return requests;
}

beforeEach(() => {
  nav.params = new URLSearchParams();
  nav.listeners.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("MemoryView", () => {
  it("lists cards with kind, scope, PR chips and the last-used date, and the Scope / Kind checkboxes narrow and can be cleared (AC30)", async () => {
    const requests = mockApi();
    const user = userEvent.setup();
    renderWithProviders(<MemoryView />);

    // Expect: card text with bold and inline code, PR chips, "used {YYYY-MM-DD}" and "never used".
    await screen.findByText("never used");
    const cards = screen.getAllByRole("listitem").filter((li) => li.querySelector("button[aria-pressed]"));
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText("try/catch", { selector: "strong" })).toBeInTheDocument();
    expect(within(cards[0]!).getByText("JSON.parse", { selector: "code" })).toBeInTheDocument();
    expect(within(cards[0]!).getByText("#401")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("#423")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("used 2026-05-20")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("never used")).toBeInTheDocument();
    expect(screen.getByText("2 entries · last curated May 29, 2026")).toBeInTheDocument();

    // Expect: unticking one scope narrows the request; unticking the others leaves none ticked and an empty list.
    const repo = screen.getByRole("checkbox", { name: /^repo/ });
    const global = screen.getByRole("checkbox", { name: /^global/ });
    const team = screen.getByRole("checkbox", { name: /^team/ });
    expect(repo).toBeChecked();
    await user.click(repo);
    await waitFor(() => expect(requests).toContain("/memory?scope=global%2Cteam"));
    await user.click(global);
    await user.click(team);
    // The last box stays unticked (it used to re-tick every box) and nothing is listed.
    expect(repo).not.toBeChecked();
    expect(global).not.toBeChecked();
    expect(team).not.toBeChecked();
    expect(screen.queryByRole("button", { pressed: false })).not.toBeInTheDocument();
    expect(screen.getByText("No memory matches")).toBeInTheDocument();
    expect(nav.params.get("scope")).toBe("none");

    // Expect: ticking one again restricts to that scope.
    await user.click(team);
    expect(team).toBeChecked();
    expect(repo).not.toBeChecked();
    expect(nav.params.get("scope")).toBe("team");

    // Expect: "Show stale (>60d)" is sent to the API.
    await user.click(screen.getByRole("checkbox", { name: "Show stale (>60d)" }));
    await waitFor(() => expect(requests.some((r) => r.includes("include_stale=true"))).toBe(true));
  });
});
