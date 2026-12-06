import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InheritedDoc, ProjectDoc, Repo } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { ProjectDocPicker } from "./ProjectDocPicker";

const repo = (id: string, name: string, polled: string | null): Repo => ({
  id,
  workspace_id: "w",
  owner: "acme",
  name,
  full_name: `acme/${name}`,
  default_branch: "main",
  clone_path: "/tmp/x",
  last_polled_at: polled,
  created_by: null,
});

const REPOS = [repo("r1", "old", "2026-12-01T10:00:00Z"), repo("r2", "fresh", "2026-12-05T10:00:00Z")];

const doc = (path: string, tokens: number | null, status: ProjectDoc["status"] = "ok"): ProjectDoc => ({
  path,
  type: path.startsWith("specs") ? "specs" : "docs",
  tokens,
  status,
  used_by: 0,
});

type Fixture = {
  repos?: Repo[];
  docs?: ProjectDoc[];
  cloned?: boolean;
  listStatus?: number;
  content?: string;
};

/** Fake API: GET /repos, GET /repos/:id/context-docs, GET /repos/:id/context-docs/content. Returns the requested list URLs. */
function mockApi({
  repos = REPOS,
  docs = [],
  cloned = true,
  listStatus = 200,
  content = "# Hi",
}: Fixture = {}) {
  const requested: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      requested.push(u.pathname);
      if (u.pathname === "/repos") return jsonResponse(repos);
      if (u.pathname.endsWith("/context-docs/content")) {
        return jsonResponse({ path: u.searchParams.get("path"), type: "docs", tokens: 1, content });
      }
      if (u.pathname.endsWith("/context-docs")) {
        if (listStatus !== 200) return jsonResponse({ error: { message: "boom" } }, listStatus);
        return jsonResponse({
          repo_id: u.pathname.split("/")[2],
          pattern: "docs/**",
          cloned,
          total_files: docs.length,
          total_tokens: 0,
          truncated: false,
          docs,
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return requested;
}

/** Holds the attached list like an owner tab does and records every onChange call. */
function Harness({
  initial = [],
  inherited,
  calls,
}: {
  initial?: string[];
  inherited?: InheritedDoc[];
  calls: { paths: string[]; repoId: string }[];
}) {
  const [attached, setAttached] = React.useState(initial);
  return (
    <ProjectDocPicker
      heading="Project context"
      attached={attached}
      inherited={inherited}
      footerNote="Injected as an untrusted block (## Project context) into every run."
      onChange={(paths, repoId) => {
        calls.push({ paths, repoId });
        setAttached(paths);
      }}
    />
  );
}

const DOCS = [
  doc("docs/a.md", 100),
  doc("docs/b.md", 200),
  doc("specs/c.md", 300),
  doc("docs/huge.md", null, "too_large"),
  doc("docs/binary.md", null, "unreadable"),
];

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("ProjectDocPicker", () => {
  it("defaults to the most recently synced repo, lists attached docs first in attach order, and totals tokens", async () => {
    const requested = mockApi({ docs: DOCS });
    renderWithProviders(<Harness initial={["specs/c.md", "docs/a.md"]} calls={[]} />);

    expect(await screen.findByRole("checkbox", { name: "specs/c.md" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "Repository" })).toHaveValue("r2");
    expect(requested).toContain("/repos/r2/context-docs");
    expect(requested).not.toContain("/repos/r1/context-docs");

    // Attached first, in attach order (not path order), then the rest.
    const attachedList = screen.getAllByRole("list")[0] as HTMLElement;
    expect(
      within(attachedList)
        .getAllByRole("checkbox")
        .map((c) => c.closest("li")?.textContent),
    ).toEqual([expect.stringContaining("specs/c.md"), expect.stringContaining("docs/a.md")]);

    expect(screen.getByText("2 of 5 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 400 tokens")).toBeInTheDocument();
    expect(
      screen.getByText("Injected as an untrusted block (## Project context) into every run."),
    ).toBeInTheDocument();
  });

  it("ticking attaches at the end and sends the whole list with the repo; unticking detaches", async () => {
    mockApi({ docs: DOCS });
    const calls: { paths: string[]; repoId: string }[] = [];
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={["docs/a.md"]} calls={calls} />);

    await user.click(await screen.findByRole("checkbox", { name: "docs/b.md" }));
    await user.click(screen.getByRole("checkbox", { name: "docs/a.md" }));

    expect(calls).toEqual([
      { paths: ["docs/a.md", "docs/b.md"], repoId: "r2" },
      { paths: ["docs/b.md"], repoId: "r2" },
    ]);
  });

  it("reorders by arrow keys on the handle and by drag, saving the whole list each time", async () => {
    mockApi({ docs: DOCS });
    const calls: { paths: string[]; repoId: string }[] = [];
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={["docs/a.md", "docs/b.md", "specs/c.md"]} calls={calls} />);

    const handle = await screen.findByRole("button", { name: "Reorder docs/a.md" });
    handle.focus();
    await user.keyboard("{ArrowDown}");
    expect(calls.at(-1)?.paths).toEqual(["docs/b.md", "docs/a.md", "specs/c.md"]);
    // Focus follows the moved handle, so a second press keeps moving it.
    await user.keyboard("{ArrowDown}");
    expect(calls.at(-1)?.paths).toEqual(["docs/b.md", "specs/c.md", "docs/a.md"]);

    const rows = screen.getAllByRole("listitem").filter((li) => li.draggable);
    const [first, , last] = rows as [HTMLElement, HTMLElement, HTMLElement];
    const data: Record<string, string> = {};
    const dataTransfer = {
      effectAllowed: "",
      setData: (k: string, v: string) => {
        data[k] = v;
      },
      getData: (k: string) => data[k],
    };
    fireEvent.dragStart(first, { dataTransfer });
    fireEvent.dragOver(last, { dataTransfer });
    fireEvent.drop(last, { dataTransfer });
    expect(calls.at(-1)?.paths).toEqual(["specs/c.md", "docs/a.md", "docs/b.md"]);
  });

  it("warns once the attached set passes 16,000 tokens", async () => {
    mockApi({ docs: [doc("docs/a.md", 9_000), doc("docs/b.md", 8_000), doc("docs/c.md", 100)] });
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={["docs/a.md"]} calls={[]} />);

    await screen.findByText("≈ 9,000 tokens");
    expect(screen.queryByText(/over the 16,000-token budget/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "docs/b.md" }));
    expect(await screen.findByText(/17,000 tokens, over the 16,000-token budget/)).toBeInTheDocument();
  });

  it("flags an attached path missing from the repo and lets it be detached", async () => {
    mockApi({ docs: DOCS });
    const calls: { paths: string[]; repoId: string }[] = [];
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={["docs/gone.md", "docs/a.md"]} calls={calls} />);

    expect(await screen.findByText("not in this repo")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "docs/gone.md" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Detach docs/gone.md" }));
    expect(calls).toEqual([{ paths: ["docs/a.md"], repoId: "r2" }]);
  });

  it("gives too large and unreadable documents no checkbox", async () => {
    mockApi({ docs: DOCS });
    renderWithProviders(<Harness calls={[]} />);

    expect(await screen.findByText("too large")).toBeInTheDocument();
    expect(screen.getByText("unreadable")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "docs/huge.md" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "docs/binary.md" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "docs/a.md" })).toBeInTheDocument();
  });

  it("lists inherited documents read-only with the skill name and counts them in the total", async () => {
    mockApi({ docs: DOCS });
    renderWithProviders(
      <Harness
        initial={["docs/a.md"]}
        inherited={[{ path: "docs/b.md", skill_id: "s1", skill_name: "security-rubric" }]}
        calls={[]}
      />,
    );

    expect(await screen.findByText("via skill security-rubric")).toBeInTheDocument();
    expect(screen.getByText("Inherited from skills")).toBeInTheDocument();
    // Read-only row: nothing to tick or detach inside it.
    const row = screen.getByText("via skill security-rubric").closest("li") as HTMLElement;
    expect(row).toHaveTextContent("docs/b.md");
    expect(within(row).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /detach|reorder/i })).not.toBeInTheDocument();
    expect(screen.getByText("≈ 300 tokens")).toBeInTheDocument();
  });

  it("switches repo and filters by path, with a no-match message", async () => {
    const requested = mockApi({ docs: DOCS });
    const user = userEvent.setup();
    renderWithProviders(<Harness calls={[]} />);

    await screen.findByRole("checkbox", { name: "docs/a.md" });
    await user.type(screen.getByRole("searchbox", { name: "Filter documents by path" }), "specs");
    expect(screen.queryByRole("checkbox", { name: "docs/a.md" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "specs/c.md" })).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByText("No documents match “specszzz”.")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Repository" }), "r1");
    await screen.findByRole("checkbox", { name: "docs/a.md" });
    expect(requested).toContain("/repos/r1/context-docs");
  });

  it("previews a document in a dialog and returns focus to the button", async () => {
    mockApi({
      docs: DOCS,
      content:
        "Hello **world** <img src=x onerror=alert(1)> ![pic](https://evil.tld/p.png) [bad](javascript:alert(1))",
    });
    const user = userEvent.setup();
    renderWithProviders(<Harness calls={[]} />);

    const trigger = await screen.findByRole("button", { name: "Preview docs/a.md" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("world")).toBeInTheDocument();
    // Untrusted text: no networked image, no raw HTML element, no script link.
    expect(dialog.querySelector("img")).toBeNull();
    expect(within(dialog).getByText(/\[image: pic\] \(https:\/\/evil\.tld\/p\.png\)/)).toBeInTheDocument();
    expect(dialog.querySelector("a[href^='javascript']")).toBeNull();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("shows no repositories, not cloned, and a load error with retry", async () => {
    mockApi({ repos: [] });
    const first = renderWithProviders(<Harness calls={[]} />);
    expect(await screen.findByText("No repositories yet")).toBeInTheDocument();
    first.unmount();

    mockApi({ cloned: false });
    const second = renderWithProviders(<Harness calls={[]} />);
    expect(await screen.findByText(/not cloned yet/)).toBeInTheDocument();
    second.unmount();

    mockApi({ listStatus: 500 });
    const user = userEvent.setup();
    renderWithProviders(<Harness calls={[]} />);
    expect(await screen.findByText("Couldn’t load the repository’s documents")).toBeInTheDocument();
    mockApi({ docs: DOCS });
    await user.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByRole("checkbox", { name: "docs/a.md" })).toBeInTheDocument();
  });
});
