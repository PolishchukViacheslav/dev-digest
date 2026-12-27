import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { SyncCiButton } from "./SyncCiButton";

afterEach(() => vi.unstubAllGlobals());

const result = (over: object = {}) => ({
  accepted: 3,
  skipped: { rejected: 1, artifact_missing: 0, artifact_expired: 2, github_error: 0 },
  degraded: false,
  message: null,
  ...over,
});

function stubFetch(handler: (path: string, method: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(String(url)).pathname;
      calls.push(`${method} ${path}`);
      return handler(path, method);
    }),
  );
  return calls;
}

describe("SyncCiButton", () => {
  it("sends one POST while busy and ignores further clicks, then shows the outcome or the degraded message; a failure shows the error inline", async () => {
    const user = userEvent.setup();
    let release: (r: Response) => void = () => {};
    const calls = stubFetch(() => new Promise<Response>((res) => (release = res)));
    renderWithProviders(<SyncCiButton />);

    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    const busy = await screen.findByRole("button", { name: "Syncing CI…" });
    await user.click(busy);
    await user.click(busy);
    release(jsonResponse(result()));
    expect(
      await screen.findByText(
        /3 new CI runs · Skipped: 1 rejected · 0 without artifact · 2 expired · 0 GitHub errors/,
      ),
    ).toBeInTheDocument();
    expect(calls.filter((c) => c === "POST /ci/refresh")).toHaveLength(1);

    // the full outcome is also the title, for when the line is cut with an ellipsis
    expect(screen.getByText(/^3 new CI runs/)).toHaveAttribute("title", expect.stringContaining("2 expired"));

    // degraded message replaces the counts
    stubFetch(() => jsonResponse(result({ degraded: true, message: "GitHub is down" })));
    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(await screen.findByText("CI sync degraded: GitHub is down")).toBeInTheDocument();

    // failure: inline alert, no outcome
    stubFetch(() => jsonResponse({ error: { code: "boom", message: "No token" } }, 500));
    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sync CI failed: No token");
    expect(screen.queryByText(/new CI runs?/)).not.toBeInTheDocument();
  });

  it("words every count with its own plural, including 1 GitHub error and 1 new CI run", async () => {
    const user = userEvent.setup();
    stubFetch(() =>
      jsonResponse(
        result({
          accepted: 1,
          skipped: { rejected: 0, artifact_missing: 1, artifact_expired: 1, github_error: 1 },
        }),
      ),
    );
    renderWithProviders(<SyncCiButton />);

    await user.click(screen.getByRole("button", { name: "Sync CI" }));
    expect(
      await screen.findByText(
        "1 new CI run · Skipped: 0 rejected · 1 without artifact · 1 expired · 1 GitHub error",
      ),
    ).toBeInTheDocument();
  });
});
