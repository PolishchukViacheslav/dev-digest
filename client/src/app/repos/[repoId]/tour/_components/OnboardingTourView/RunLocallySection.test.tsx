import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OnboardingSection } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { RunLocallySection } from "./RunLocallySection";

afterEach(() => vi.unstubAllGlobals());

const run: OnboardingSection = {
  kind: "run_locally",
  title: "How to run locally",
  body: "",
  diagram: null,
  links: [],
  tasks: [],
  steps: [
    { command: "docker compose up -d", cwd: ".", note: "needs Docker" },
    { command: "pnpm dev", cwd: "server", note: "starts the API" },
  ],
};

describe("RunLocallySection", () => {
  it("copies the root step as is, the `server` step as `cd server && …`, never the note, and shows Copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderWithProviders(<RunLocallySection section={run} />);

    await userEvent.click(screen.getByRole("button", { name: "Copy command: docker compose up -d" }));
    expect(writeText).toHaveBeenLastCalledWith("docker compose up -d");
    expect(await screen.findByText("Copied")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Copy command: cd server && pnpm dev" }));
    expect(writeText).toHaveBeenLastCalledWith("cd server && pnpm dev");
    expect(writeText.mock.calls.flat().join(" ")).not.toMatch(/needs Docker|starts the API/);
    expect(screen.getByText("starts the API")).toBeInTheDocument();
    // shows the command exactly as copied
    expect(screen.getByText("cd server && pnpm dev")).toBeInTheDocument();
  });

  it("falls back to execCommand when the clipboard API rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    renderWithProviders(<RunLocallySection section={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy command: cd server && pnpm dev" }));
    expect(exec).toHaveBeenCalledWith("copy");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });
});
