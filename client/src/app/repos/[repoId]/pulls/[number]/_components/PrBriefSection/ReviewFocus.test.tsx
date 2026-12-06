import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReviewFocusItem } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { ReviewFocus } from "./ReviewFocus";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/7" }));

afterEach(() => vi.unstubAllGlobals());

function stubPull(paths: string[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ id: "pr-1", files: paths.map((path) => ({ path, additions: 1, deletions: 0 })) })),
  );
}

const items: ReviewFocusItem[] = [
  { file: "src/auth.ts", line: 12, reason: "Expired tokens skip the guard" },
  { file: "src/db.ts", line: 40, reason: "Query has no limit" },
  { file: "src/blast-only.ts", line: 5, reason: "Caller of a changed symbol" },
];

describe("ReviewFocus", () => {
  it("an in-diff item is a link to ?tab=diff&file=…&line=… named 'Open <file> at line <n>'", async () => {
    stubPull(["src/auth.ts", "src/db.ts"]);
    renderWithProviders(<ReviewFocus prId="pr-1" items={items} />);

    expect(screen.getByRole("heading", { name: /Review focus — read these first/ })).toHaveTextContent("3");
    const link = await screen.findByRole("link", { name: "Open src/auth.ts at line 12" });
    expect(link).toHaveAttribute("href", "/repos/r1/pulls/7?tab=diff&file=src%2Fauth.ts&line=12");
    expect(link).toHaveTextContent("src/auth.ts:12");

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("src/auth.ts:12— Expired tokens skip the guard");
    expect(rows[1]).toHaveTextContent("src/db.ts:40— Query has no limit");
    expect(within(rows[1]!).getByRole("link", { name: "Open src/db.ts at line 40" })).toHaveAttribute(
      "href",
      "/repos/r1/pulls/7?tab=diff&file=src%2Fdb.ts&line=40",
    );
  });

  it("a blast-only file stays on Overview and shows 'File not in this PR's diff'", async () => {
    stubPull(["src/auth.ts", "src/db.ts"]);
    const user = userEvent.setup();
    renderWithProviders(<ReviewFocus prId="pr-1" items={items} />);

    const button = await screen.findByRole("button", { name: "Open src/blast-only.ts at line 5" });
    expect(screen.queryByRole("link", { name: "Open src/blast-only.ts at line 5" })).not.toBeInTheDocument();
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();

    await user.click(button);
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
  });

  it("empty list shows 'No review focus suggested.'", () => {
    stubPull([]);
    renderWithProviders(<ReviewFocus prId="pr-1" items={[]} />);
    expect(screen.getByText("No review focus suggested.")).toBeInTheDocument();
  });
});
