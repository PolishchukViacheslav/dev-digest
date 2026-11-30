import { describe, it, expect, beforeEach, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Repo } from "@devdigest/shared";
import { mockApi } from "@/test/mockApi";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { useActiveRepo, useRepoNotFound } from "./repoContext";

const { pathname } = vi.hoisted(() => ({ pathname: { current: "/" } }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

import { RepoProvider } from "./RepoProvider";

function repo(id: string): Repo {
  return {
    id,
    workspace_id: "w1",
    owner: "acme",
    name: id,
    full_name: `acme/${id}`,
    default_branch: "main",
    clone_path: null,
    last_polled_at: null,
    created_by: null,
  };
}

const REPOS = [repo("first"), repo("second"), repo("picked")];

/** Shows what a repo-scoped page reads from the context. */
function ActiveRepoProbe({ urlRepoId }: { urlRepoId?: string }) {
  const { repoId, activeRepo, setRepoId } = useActiveRepo();
  const notFound = useRepoNotFound(urlRepoId);
  return (
    <>
      <p>active: {activeRepo?.full_name ?? repoId ?? "none"}</p>
      <p>not found: {String(notFound)}</p>
      <button type="button" onClick={() => setRepoId("second")}>
        switch to second
      </button>
    </>
  );
}

function renderProvider(path: string, urlRepoId?: string) {
  pathname.current = path;
  return renderWithProviders(
    <RepoProvider>
      <ActiveRepoProbe urlRepoId={urlRepoId} />
    </RepoProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("RepoProvider — which repo is active", () => {
  it("the repo in the URL wins over the stored pick and the first repo", async () => {
    mockApi({ "GET /repos": REPOS });
    localStorage.setItem("dd-repo", "picked");
    renderProvider("/repos/second/pulls/482");
    expect(await screen.findByText("active: acme/second")).toBeInTheDocument();
  });

  it("outside a repo route the last picked repo stays active, and picking one is remembered", async () => {
    mockApi({ "GET /repos": REPOS });
    localStorage.setItem("dd-repo", "picked");
    const user = userEvent.setup();
    renderProvider("/agents");
    expect(await screen.findByText("active: acme/picked")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "switch to second" }));
    expect(screen.getByText("active: acme/second")).toBeInTheDocument();
    expect(localStorage.getItem("dd-repo")).toBe("second");
  });

  it("with no repo in the URL and none picked, the first repo is active once the list loads", async () => {
    mockApi({ "GET /repos": REPOS });
    renderProvider("/agents");
    expect(screen.getByText("active: none")).toBeInTheDocument();
    expect(await screen.findByText("active: acme/first")).toBeInTheDocument();
  });

  it("decodes an encoded repo id from the URL", async () => {
    mockApi({ "GET /repos": [repo("first"), repo("a b")] });
    renderProvider("/repos/a%20b/pulls");
    expect(await screen.findByText("active: acme/a b")).toBeInTheDocument();
  });
});

describe("useRepoNotFound", () => {
  it("stays false while the repos load, then is true for an id no repo has", async () => {
    let answer: (r: Response) => void = () => {};
    mockApi({ "GET /repos": () => new Promise<Response>((resolve) => (answer = resolve)) });
    renderProvider("/repos/gone/pulls", "gone");
    expect(screen.getByText("not found: false")).toBeInTheDocument();

    answer(jsonResponse(REPOS));
    expect(await screen.findByText("not found: true")).toBeInTheDocument();
  });

  it("is false for a known id, and when the repos can't be loaded (the page shows that error)", async () => {
    mockApi({ "GET /repos": REPOS });
    const { unmount } = renderProvider("/repos/second/pulls", "second");
    expect(await screen.findByText("active: acme/second")).toBeInTheDocument();
    expect(screen.getByText("not found: false")).toBeInTheDocument();
    unmount();

    mockApi({ "GET /repos": jsonResponse({ error: { code: "db", message: "down" } }, 503) });
    renderProvider("/repos/gone/pulls", "gone");
    // The repo id from the URL is shown even though no repo matched.
    expect(await screen.findByText("active: gone")).toBeInTheDocument();
    expect(screen.getByText("not found: false")).toBeInTheDocument();
  });
});
