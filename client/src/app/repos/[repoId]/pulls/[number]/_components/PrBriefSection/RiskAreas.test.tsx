import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Risk } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { RiskAreas } from "./RiskAreas";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/pulls/7" }));

afterEach(() => vi.unstubAllGlobals());

function stubPull(paths: string[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ id: "pr-1", files: paths.map((path) => ({ path, additions: 1, deletions: 0 })) })),
  );
}

const risks: Risk[] = [
  {
    kind: "auth",
    title: "Token check skipped",
    explanation: "The guard returns early for expired tokens.",
    severity: "high",
    file_refs: ["src/auth.ts:12-20", "src/session.ts:3"],
  },
  {
    kind: "perf",
    title: "Unbounded query",
    explanation: "The list query has no limit.",
    severity: "medium",
    file_refs: ["src/db.ts:40"],
  },
];

describe("RiskAreas", () => {
  it("shows every title with its file refs, and expanding shows explanation and severity", async () => {
    stubPull(["src/auth.ts", "src/session.ts", "src/db.ts"]);
    const user = userEvent.setup();
    renderWithProviders(<RiskAreas prId="pr-1" risks={risks} />);

    expect(screen.getByText("Token check skipped")).toBeInTheDocument();
    expect(screen.getByText("Unbounded query")).toBeInTheDocument();
    expect(screen.getByText("src/auth.ts:12")).toBeInTheDocument();
    expect(screen.getByText("src/session.ts:3")).toBeInTheDocument();
    expect(screen.getByText("src/db.ts:40")).toBeInTheDocument();
    expect(screen.queryByText("The guard returns early for expired tokens.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Details for Token check skipped" }));
    expect(screen.getByText("The guard returns early for expired tokens.")).toBeInTheDocument();
    expect(screen.getByText("Severity: high")).toBeInTheDocument();
    expect(screen.queryByText("The list query has no limit.")).not.toBeInTheDocument();
  });

  it("a file ref opens the diff at its first line", async () => {
    stubPull(["src/auth.ts", "src/session.ts", "src/db.ts"]);
    renderWithProviders(<RiskAreas prId="pr-1" risks={risks} />);

    const link = await screen.findByRole("link", { name: "Open src/auth.ts at line 12" });
    expect(link).toHaveAttribute("href", "/repos/r1/pulls/7?tab=diff&file=src%2Fauth.ts&line=12");
  });

  it("empty list shows 'No notable risks flagged.'", () => {
    stubPull([]);
    renderWithProviders(<RiskAreas prId="pr-1" risks={[]} />);
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
  });
});
