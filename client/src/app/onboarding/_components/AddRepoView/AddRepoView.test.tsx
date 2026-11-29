import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { AddRepoView } from "./AddRepoView";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});

const urlInput = () => screen.getByPlaceholderText("https://github.com/owner/repo");

describe("AddRepoView", () => {
  it("pressing Enter again while the repo is cloning sends no second request", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {})); // the clone never finishes
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderWithProviders(<AddRepoView />);

    await user.type(urlInput(), "https://github.com/acme/payments-api");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("button", { name: "Cloning…" })).toBeDisabled();
    await user.keyboard("{Enter}");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows a failed add inline, without a second copy in an error toast", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: { code: "conflict", message: "Repository already added" } }, 409),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<AddRepoView />);

    await user.type(urlInput(), "https://github.com/acme/payments-api{Enter}");

    expect(await screen.findByText("Repository already added")).toBeInTheDocument();
    expect(screen.getAllByText("Repository already added")).toHaveLength(1);
    expect(within(screen.getByRole("status")).queryByText("Repository already added")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});
