import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { ContextTab } from "./ContextTab";

const SKILL_ID = "sk1";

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

function mockApi(initial: string[]) {
  let saved = initial;
  const puts: Put[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path === `/skills/${SKILL_ID}/context-docs` && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as Put;
        puts.push(body);
        saved = body.paths;
        return jsonResponse({ paths: saved });
      }
      if (path === `/skills/${SKILL_ID}/context-docs`) return jsonResponse({ paths: saved });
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

describe("Skill Editor — Context tab", () => {
  it("heading N attached, inheritance note, and Serializes as lists ## Project specifications then - <path> per attached path in order", async () => {
    mockApi(["specs/c.md", "docs/a.md"]);
    renderWithProviders(<ContextTab skillId={SKILL_ID} />);

    expect(await screen.findByText("Project context to use · 2 attached")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(screen.getByText("Serializes as")).toBeInTheDocument();
    const block = screen.getByText(/^## Project specifications/, { selector: "pre" });
    expect(block.textContent).toBe("## Project specifications\n- specs/c.md\n- docs/a.md");
  });

  it("ticking a document saves the skill's whole ordered list", async () => {
    const puts = mockApi(["docs/a.md"]);
    const user = userEvent.setup();
    renderWithProviders(<ContextTab skillId={SKILL_ID} />);

    await user.click(await screen.findByRole("checkbox", { name: "docs/b.md" }));
    await waitFor(() => expect(puts).toEqual([{ repo_id: "r1", paths: ["docs/a.md", "docs/b.md"] }]));
    expect(await screen.findByText("Project context to use · 2 attached")).toBeInTheDocument();
  });
});
