import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { settingsQueries } from "@/lib/queries/settingsQueries";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { SettingsModels } from "./SettingsModels";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SettingsModels", () => {
  it("two quick model changes are both saved, even before the first save returns", async () => {
    const puts: unknown[] = [];
    let finishFirstPut = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/settings") && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { feature_models: unknown };
          puts.push(body);
          if (puts.length === 1) await new Promise<void>((resolve) => (finishFirstPut = resolve));
          return jsonResponse(body);
        }
        if (url.endsWith("/settings")) return jsonResponse({ feature_models: {} });
        if (url.endsWith("/providers/openrouter/models")) {
          return jsonResponse([{ id: "vendor/model-a" }, { id: "vendor/model-b" }]);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<SettingsModels />);
    await waitFor(() => expect(queryClient.getQueryData(settingsQueries.detail().queryKey)).toBeDefined());

    // Onboarding Tour (default deepseek/…) → model-a; Conventions (default gpt-5.4) → model-b.
    await user.click(screen.getAllByText("deepseek/deepseek-v4-flash")[0] as HTMLElement);
    await user.click(await screen.findByRole("button", { name: "vendor/model-a" }));
    await user.click(screen.getByText("gpt-5.4"));
    await user.click(await screen.findByRole("button", { name: "vendor/model-b" }));
    finishFirstPut();

    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toEqual({
      feature_models: {
        onboarding: { provider: "openrouter", model: "vendor/model-a" },
        conventions: { provider: "openrouter", model: "vendor/model-b" },
      },
    });
  });
});
