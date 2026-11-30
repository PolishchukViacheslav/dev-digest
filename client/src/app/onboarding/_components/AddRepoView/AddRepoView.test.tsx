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

const urlInput = () => screen.getByRole("textbox", { name: "Repository URL" });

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

    expect(await screen.findByRole("alert")).toHaveTextContent("Repository already added");
    expect(screen.getAllByText("Repository already added")).toHaveLength(1);
    expect(urlInput()).toHaveAttribute("aria-invalid", "true");
    expect(urlInput()).toHaveAccessibleDescription(expect.stringContaining("Repository already added"));
    expect(within(screen.getByRole("status")).queryByText("Repository already added")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("AddRepoView — links", () => {
  it("links to the API Keys settings with a real link", () => {
    renderWithProviders(<AddRepoView />);
    expect(screen.getByRole("link", { name: "Settings → API Keys" })).toHaveAttribute(
      "href",
      "/settings/api-keys",
    );
  });
});
