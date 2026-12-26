import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import type { Agent } from "@devdigest/shared";
import AgentEditorPage from "./page";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "a1" }),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));
// The shell needs the whole app context; the editor header is what matters here.
vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function agent(id: string, name: string): Agent {
  return {
    id,
    name,
    description: `${name} agent`,
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "",
    enabled: true,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
  } as Agent;
}

const AGENTS = [agent("a1", "Security"), agent("a2", "Style"), agent("a3", "Perf")];

/** Fake API: three enabled agents, the open one is Security (a1); anything else is an empty list. */
function mockApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      if (path === "/agents") return jsonResponse(AGENTS);
      if (path === "/agents/a1") return jsonResponse(AGENTS[0]);
      return jsonResponse([]);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
});

describe("Agent Editor header picker (AC7)", () => {
  it("opens Configure run with the checked agents preselected and no PR", async () => {
    mockApi();
    const user = userEvent.setup();
    renderWithProviders(<AgentEditorPage />);

    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    // Expect: the same agent list as everywhere else, every enabled agent checked.
    expect(await screen.findByRole("checkbox", { name: /Style/ })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: /Style/ }));
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));

    // Expect: no run starts here; the page goes to a blank Configure run with exactly the checked agents and no `pr`.
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith("/multi-agent?new=1&agents=a1,a3");
  });
});
