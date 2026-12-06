import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InheritedDoc } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { ContextTab } from "./ContextTab";

const AGENT_ID = "ag1";

const REPO = {
  id: "r1",
  workspace_id: "w",
  owner: "acme",
  name: "app",
  full_name: "acme/app",
  default_branch: "main",
  clone_path: "/tmp/x",
  last_polled_at: "2026-12-05T10:00:00Z",
  created_by: null,
};

const DOCS = ["docs/a.md", "docs/b.md", "specs/c.md"].map((path, i) => ({
  path,
  type: path.startsWith("specs") ? "specs" : "docs",
  tokens: 100 * (i + 1),
  status: "ok",
  used_by: 0,
}));

type Put = { repo_id: string; paths: string[] };

/**
 * Fake API for one agent. `reject` makes every PUT answer 422 with per-path reasons, as the server does
 * when a path is not a readable regular file inside the clone.
 */
function mockApi({
  saved,
  inherited = [],
  reject = false,
}: {
  saved: string[];
  inherited?: InheritedDoc[];
  reject?: boolean;
}) {
  const puts: Put[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path === `/agents/${AGENT_ID}/context-docs` && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as Put;
        puts.push(body);
        if (reject) {
          return jsonResponse(
            {
              error: {
                code: "validation_failed",
                message: "Some paths cannot be attached",
                details: { paths: [{ path: "docs/b.md", reason: "not a regular file" }] },
              },
            },
            422,
          );
        }
        saved = body.paths;
        return jsonResponse({ paths: saved });
      }
      if (path === `/agents/${AGENT_ID}/context-docs`) return jsonResponse({ paths: saved });
      if (path === `/agents/${AGENT_ID}/context-docs/inherited`) return jsonResponse(inherited);
      if (path === "/repos") return jsonResponse([REPO]);
      if (path === "/repos/r1/context-docs") {
        return jsonResponse({
          repo_id: "r1",
          pattern: "docs/**",
          cloned: true,
          total_files: DOCS.length,
          total_tokens: 600,
          truncated: false,
          docs: DOCS,
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return puts;
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("Agent Editor — Context tab", () => {
  it("shows the attached count, the untrusted-block note and inherited docs; saves the whole list with the repo", async () => {
    const puts = mockApi({
      saved: ["docs/a.md"],
      inherited: [{ path: "specs/c.md", skill_id: "s1", skill_name: "security-rubric" }],
    });
    const user = userEvent.setup();
    renderWithProviders(<ContextTab agentId={AGENT_ID} />);

    expect(await screen.findByText("1 of 3 attached")).toBeInTheDocument();
    expect(screen.getByText("Project context")).toBeInTheDocument();
    expect(screen.getByText("via skill security-rubric")).toBeInTheDocument();
    // a (100) + inherited c (300)
    expect(screen.getByText("≈ 400 tokens")).toBeInTheDocument();
    expect(
      screen.getByText("Injected as an untrusted block (## Project context) into every run."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "docs/b.md" }));
    await waitFor(() => expect(puts).toEqual([{ repo_id: "r1", paths: ["docs/a.md", "docs/b.md"] }]));
    expect(await screen.findByText("2 of 3 attached")).toBeInTheDocument();
  });

  it("rolls back to the last saved list and shows each rejected path when a save fails", async () => {
    const puts = mockApi({ saved: ["docs/a.md"], reject: true });
    const user = userEvent.setup();
    renderWithProviders(<ContextTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("checkbox", { name: "docs/b.md" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The previous selection is kept.");
    expect(alert).toHaveTextContent("docs/b.md: not a regular file");
    expect(puts).toHaveLength(1);
    // The optimistic tick is undone: back to the saved list.
    await waitFor(() => expect(screen.getByText("1 of 3 attached")).toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "docs/b.md" })).not.toBeChecked();
  });

  it("shows an error with retry when the attachments cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { message: "boom" } }, 500)),
    );
    const user = userEvent.setup();
    renderWithProviders(<ContextTab agentId={AGENT_ID} />);

    expect(await screen.findByText("Could not load the attached documents.")).toBeInTheDocument();
    mockApi({ saved: [] });
    await user.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByText("0 of 3 attached")).toBeInTheDocument();
  });
});
