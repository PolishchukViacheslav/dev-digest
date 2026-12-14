// Covers: the Skill Editor header "Run on evals" starts the skill's run with the agent picked in the Evals tab
// (EP-AC46, the picker state lives in this page view and is shared with the header).
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { SkillDetailView } from "./SkillDetailView";

vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tab=evals"),
}));

const ALPHA = "11111111-1111-4111-8111-111111111111";
const ZETA = "22222222-2222-4222-8222-222222222222";
const skill = {
  id: "s1", name: "breaking-change", description: "d", type: "rubric", source: "manual", body: "b",
  enabled: true, version: 1, evidence_files: null,
};
const agent = (id: string, name: string) => ({
  id, name, description: "", provider: "openai", model: "m", system_prompt: "", enabled: true, version: 1,
  strategy: "single-pass", ci_fail_on: "critical", repo_intel: true,
});

type Call = { method: string; path: string; body?: unknown };

function mockApi(calls: Call[]) {
  let runs: EvalRunSummary[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === "/skills" && method === "GET") return jsonResponse([skill]);
      if (path === "/skills/s1" && method === "GET") return jsonResponse(skill);
      if (path === "/agents" && method === "GET") return jsonResponse([agent(ZETA, "Zeta Reviewer"), agent(ALPHA, "Alpha Reviewer")]);
      if (path === "/skills/s1/eval-cases" && method === "GET") return jsonResponse([]);
      if (path === "/skills/s1/eval-runs" && method === "GET") return jsonResponse({ runs, callout: null });
      if (path === "/skills/s1/eval-runs" && method === "POST") {
        runs = [{ id: "r1", agent_id: ZETA, agent_name: "Zeta Reviewer", status: "running", progress: { done: 0, total: 1 } } as EvalRunSummary];
        return jsonResponse(runs[0], 202);
      }
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("Skill Editor — header Run on evals follows the Evals tab agent picker", () => {
  it("runs with the default agent shown in the picker, then with the agent picked in the tab", async () => {
    const calls: Call[] = [];
    mockApi(calls);
    const user = userEvent.setup();
    renderWithProviders(<SkillDetailView skillId="s1" />);

    const picker = await screen.findByRole("combobox", { name: "Run with agent" });
    // with no earlier skill run, the default is the first enabled agent by name (the server's rule)
    await waitFor(() => expect(picker).toHaveValue(ALPHA));
    await user.selectOptions(picker, ZETA);
    await user.click(screen.getByRole("button", { name: "Run on evals" }));
    // the header starts the skill run with the agent picked in the tab
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST" && c.path === "/skills/s1/eval-runs")?.body).toEqual({ agent_id: ZETA }),
    );
  });
});
