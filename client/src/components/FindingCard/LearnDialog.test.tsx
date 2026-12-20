import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { FindingCard } from "./FindingCard";

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 14,
  rationale: "A live key is committed.",
  suggestion: null,
  confidence: 0.95,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function mockApi(learn: (body: unknown) => Response) {
  const requests: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method: init?.method ?? "GET", path, body });
      if (path === "/findings/f1/learn") return learn(body);
      if (path === "/pulls/pr1/comments") return jsonResponse({ id: 1 });
      return jsonResponse({}, 404);
    }),
  );
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

describe("Learn on a FindingCard", () => {
  it("is disabled with a hint until the finding is accepted or dismissed", () => {
    mockApi(() => jsonResponse({}));
    renderWithProviders(<FindingCard f={FINDING} defaultExpanded prId="pr1" prNumber={7} />);

    const learn = screen.getByRole("button", { name: "Learn" });
    expect(learn).toBeDisabled();
    expect(learn).toHaveAttribute("title", "Accept or dismiss first");
  });

  it("prefills a dismissed finding as a learning, saves it and reports the entry as new", async () => {
    const requests = mockApi(() => jsonResponse({ memory_id: "m1", created: true }));
    const user = userEvent.setup();
    renderWithProviders(
      <FindingCard
        f={{ ...FINDING, dismissed_at: "2026-12-20T10:00:00.000Z" }}
        defaultExpanded
        prId="pr1"
        prNumber={7}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Learn" }));
    // Expect: DEC5 prefill — text from the decision, kind learning, scope repo, confidence 90.
    const dialog = await screen.findByRole("dialog", { name: "Learn from this finding" });
    expect(screen.getByRole("textbox", { name: "What to remember" })).toHaveValue(
      "Do not flag “Hardcoded key” in src/config.ts — dismissed on PR #7",
    );
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveValue("learning");
    expect(screen.getByRole("combobox", { name: "Scope" })).toHaveValue("repo");
    expect(screen.getByRole("spinbutton", { name: "Confidence (%)" })).toHaveValue(90);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save to memory" }));
    // Expect: exactly the confirmed values go to the API; the dialog says the entry was created.
    expect(await screen.findByText(/Saved to memory\./)).toBeInTheDocument();
    expect(requests.find((r) => r.path === "/findings/f1/learn")?.body).toEqual({
      content: "Do not flag “Hardcoded key” in src/config.ts — dismissed on PR #7",
      kind: "learning",
      scope: "repo",
      confidence: 0.9,
      confirm_wide_scope: false,
    });
    expect(dialog).toBeInTheDocument();
  });

  it("prefills an accepted finding as a convention and says when the finding already had an entry", async () => {
    mockApi(() => jsonResponse({ memory_id: "m1", created: false }));
    const user = userEvent.setup();
    renderWithProviders(
      <FindingCard
        f={{ ...FINDING, accepted_at: "2026-12-20T10:00:00.000Z" }}
        defaultExpanded
        prId="pr1"
        prNumber={7}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Learn" }));
    expect(await screen.findByRole("textbox", { name: "What to remember" })).toHaveValue(
      "Flag “Hardcoded key” in src/config.ts — accepted on PR #7",
    );
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveValue("convention");
    await user.click(screen.getByRole("button", { name: "Save to memory" }));
    expect(await screen.findByText(/already learned/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Memory" })).toHaveAttribute("href", "/memory");
  });

  it("team scope requires the confirmation tick", async () => {
    const requests = mockApi(() => jsonResponse({ memory_id: "m1", created: true }));
    const user = userEvent.setup();
    renderWithProviders(
      <FindingCard
        f={{ ...FINDING, accepted_at: "2026-12-20T10:00:00.000Z" }}
        defaultExpanded
        prId="pr1"
        prNumber={7}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Learn" }));
    await user.selectOptions(await screen.findByRole("combobox", { name: "Scope" }), "team");
    // Expect: the checkbox appears, and saving stays off until it is ticked.
    const confirm = screen.getByRole("checkbox", { name: "Apply to every repository in this workspace" });
    expect(confirm).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save to memory" })).toBeDisabled();
    await user.click(confirm);
    await user.click(screen.getByRole("button", { name: "Save to memory" }));

    await waitFor(() => expect(requests.some((r) => r.path === "/findings/f1/learn")).toBe(true));
    expect(requests.find((r) => r.path === "/findings/f1/learn")?.body).toMatchObject({
      scope: "team",
      confirm_wide_scope: true,
    });
  });

  it("shows the server's refusal inside the dialog", async () => {
    mockApi(() =>
      jsonResponse({ error: { code: "wide_scope_unconfirmed", message: "Confirm the wide scope." } }, 422),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <FindingCard
        f={{ ...FINDING, dismissed_at: "2026-12-20T10:00:00.000Z" }}
        defaultExpanded
        prId="pr1"
        prNumber={7}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Learn" }));
    await user.click(await screen.findByRole("button", { name: "Save to memory" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("Reply to author on a FindingCard", () => {
  it("posts the text as a review comment on the finding's file and last line", async () => {
    const requests = mockApi(() => jsonResponse({}));
    const user = userEvent.setup();
    renderWithProviders(<FindingCard f={FINDING} defaultExpanded prId="pr1" prNumber={7} />);

    await user.click(screen.getByRole("button", { name: "Reply to author" }));
    const send = screen.getByRole("button", { name: "Send reply" });
    expect(send).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Reply to the author" }), "Please rotate this key.");
    await user.click(send);

    // Expect: path, line (end line), side and body.
    await waitFor(() => expect(requests.some((r) => r.path === "/pulls/pr1/comments")).toBe(true));
    expect(requests.find((r) => r.path === "/pulls/pr1/comments")?.body).toEqual({
      path: "src/config.ts",
      line: 14,
      side: "RIGHT",
      body: "Please rotate this key.",
    });
    // Expect: the form closes after a successful post.
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Reply to the author" })).not.toBeInTheDocument(),
    );
  });

  it("shows GitHub's error inline and keeps the draft", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { error: { code: "github_error", message: "Connect a GitHub token to post comments." } },
          400,
        ),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<FindingCard f={FINDING} defaultExpanded prId="pr1" prNumber={7} />);

    await user.click(screen.getByRole("button", { name: "Reply to author" }));
    await user.type(screen.getByRole("textbox", { name: "Reply to the author" }), "Please rotate this key.");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Connect a GitHub token|400/);
    expect(screen.getByRole("textbox", { name: "Reply to the author" })).toHaveValue(
      "Please rotate this key.",
    );
  });
});
