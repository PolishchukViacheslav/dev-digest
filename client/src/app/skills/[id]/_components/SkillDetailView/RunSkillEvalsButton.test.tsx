import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { RunSkillEvalsButton } from "./RunSkillEvalsButton";

const run = (status: EvalRunSummary["status"]) =>
  ({
    id: "r1",
    agent_id: "ag1",
    agent_name: "Security Reviewer",
    status,
    progress: { done: 0, total: 2 },
  }) as EvalRunSummary;

type Call = { method: string; path: string; body?: unknown };

function mockApi(state: { runs: EvalRunSummary[]; calls: Call[]; post?: () => Response }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      state.calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === "/skills/s1/eval-runs" && method === "GET") return jsonResponse({ runs: state.runs, callout: null });
      if (path === "/skills/s1/eval-runs" && method === "POST") {
        if (state.post) return state.post();
        state.runs = [run("running")];
        return jsonResponse(state.runs[0], 202);
      }
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("Skill Editor header — Run on evals", () => {
  it("starts a skill run with an empty JSON body, opens the Evals tab, then stays disabled while it runs", async () => {
    const state = { runs: [] as EvalRunSummary[], calls: [] as Call[] };
    mockApi(state);
    const onStarted = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<RunSkillEvalsButton skillId="s1" pickedAgentId={null} onStarted={onStarted} />);

    const button = screen.getByRole("button", { name: "Run on evals" });
    await waitFor(() => expect(state.calls.some((c) => c.method === "GET")).toBe(true));
    await user.click(button);
    expect(onStarted).toHaveBeenCalledOnce();
    await waitFor(() => expect(button).toBeDisabled());
    // With no agent known to the client, the body is empty and the server picks the agent (same rule).
    expect(state.calls.find((c) => c.method === "POST")).toEqual({ method: "POST", path: "/skills/s1/eval-runs", body: {} });
  });

  it("shows why a start failed, e.g. no agent to run with", async () => {
    mockApi({
      runs: [],
      calls: [],
      post: () => jsonResponse({ error: { code: "no_agent", message: "no agent" } }, 422),
    });
    const user = userEvent.setup();
    renderWithProviders(<RunSkillEvalsButton skillId="s1" pickedAgentId={null} onStarted={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Run on evals" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No agent can run these cases. Create or enable an agent first.",
    );
    expect(screen.getByRole("button", { name: "Run on evals" })).toBeEnabled();
  });
});
