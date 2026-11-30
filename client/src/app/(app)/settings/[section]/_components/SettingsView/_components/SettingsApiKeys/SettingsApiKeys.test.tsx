import { describe, it, expect } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ConnTestResult, SecretsStatus } from "@devdigest/shared";
import { type ApiCall, mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
import messages from "@messages/en/settings.json";
import { SettingsApiKeys } from "./SettingsApiKeys";

/** S11 (security hardening) — a verified key leaves the input; a failed one stays for fixing. */

const STATUS: SecretsStatus = { openai: true, anthropic: false, openrouter: false, github: false };

/** Fake API: key status, and a connection test that answers `result`. */
function mockKeysApi(result: ConnTestResult): ApiCall[] {
  return mockApi({
    "GET /settings/secrets-status": STATUS,
    "POST /settings/test-connection": result,
  });
}

const renderView = () => renderWithProviders(<SettingsApiKeys />);

async function typeAndTest(value: string) {
  const input = screen.getByLabelText(messages.apiKeys.openaiLabel) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  // One "Test connection" button per key row; the first row is OpenAI's.
  fireEvent.click(screen.getAllByRole("button", { name: messages.apiKeys.testConnection })[0] as HTMLElement);
  return input;
}

const requests = (calls: ApiCall[]) => calls.map((c) => `${c.method} ${c.path}`);

describe("SettingsApiKeys", () => {
  it("clears the input after the key is verified and saved, and refreshes the key status", async () => {
    const calls = mockKeysApi({ provider: "openai", ok: true, message: "OK — 3 models available" });
    renderView();
    await waitFor(() => expect(requests(calls)).toEqual(["GET /settings/secrets-status"]));
    const input = await typeAndTest("sk-new");
    await screen.findByText("OK — 3 models available");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ provider: "openai", key: "sk-new" });
    await waitFor(() => expect(input.value).toBe(""));
    // The "Configured / Not set" badges are fetched again.
    await waitFor(() =>
      expect(requests(calls)).toEqual([
        "GET /settings/secrets-status",
        "POST /settings/test-connection",
        "GET /settings/secrets-status",
      ]),
    );
  });

  it("keeps the input when the check fails, so the typo can be fixed", async () => {
    mockKeysApi({ provider: "openai", ok: false, message: "401 — key not saved" });
    renderView();
    const input = await typeAndTest("sk-typo");
    await screen.findByText("401 — key not saved");
    expect(input.value).toBe("sk-typo");
  });
});

describe("SettingsApiKeys — key field", () => {
  it("is labelled, keeps the key away from spellcheck and autofill, and the eye button reveals it", async () => {
    mockKeysApi({ provider: "openai", ok: true, message: "OK" });
    const user = userEvent.setup();
    renderView();
    expect(await screen.findByText(messages.apiKeys.configured)).toBeInTheDocument();
    const input = screen.getByLabelText(messages.apiKeys.openaiLabel) as HTMLInputElement;
    expect(input).toHaveAccessibleDescription(messages.apiKeys.openaiHint);
    // One eye button per key row; the first row is OpenAI's.
    const reveal = screen.getAllByRole("button", { name: messages.apiKeys.revealKey })[0] as HTMLElement;

    for (const revealed of [false, true]) {
      expect(input).toHaveAttribute("type", revealed ? "text" : "password");
      expect(input).toHaveAttribute("spellcheck", "false");
      expect(input).toHaveAttribute("autocomplete", "off");
      expect(input).toHaveAttribute("autocapitalize", "off");
      expect(reveal).toHaveAttribute("aria-pressed", String(revealed));
      if (!revealed) await user.click(reveal);
    }
  });

  it("announces the test result and ties a failure to the field", async () => {
    mockKeysApi({ provider: "openai", ok: false, message: "401 — key not saved" });
    const user = userEvent.setup();
    renderView();
    const input = screen.getByLabelText(messages.apiKeys.openaiLabel);
    await user.type(input, "sk-typo");
    await user.click(
      screen.getAllByRole("button", { name: messages.apiKeys.testConnection })[0] as HTMLElement,
    );
    const result = await screen.findByText("401 — key not saved");
    expect(result.closest('[role="status"]')).not.toBeNull();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(expect.stringContaining("401 — key not saved"));
  });
});
