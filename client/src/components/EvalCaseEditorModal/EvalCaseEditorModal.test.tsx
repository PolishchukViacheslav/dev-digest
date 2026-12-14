import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCase, EvalCaseRun } from "@devdigest/shared";
import { agentOwner } from "@/lib/queries/evalQueries";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { EvalCaseEditorModal } from "./EvalCaseEditorModal";

/** src/a.ts adds lines 10-12. */
const DIFF = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -9,2 +9,5 @@", " a", "+b", "+c", "+d", " e"].join("\n");

function savedCase(over: Partial<EvalCase> = {}): EvalCase {
  return {
    id: "c1",
    agent_id: "ag1",
    skill_id: null,
    name: "sql-injection",
    expectation: { type: "must_find", file: "src/a.ts", start_line: 10, end_line: 12, severity: null, category: null, title: null },
    source: null,
    notes: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
    input: { diff: DIFF, files: ["src/a.ts"], pr: { title: "Add query", description: "" } },
    ...over,
  };
}

function draftRun(c: EvalCase): EvalCaseRun {
  return {
    run_id: null,
    case_id: null,
    agent_id: "ag1",
    agent_name: "Security Reviewer",
    agent_version: 1,
    provider: "openai",
    model: "gpt-4.1",
    started_at: "2026-12-14T10:00:00Z",
    finished_at: "2026-12-14T10:00:03Z",
    result: {
      case_id: "draft",
      case_name: c.name,
      expectation: { ...c.expectation, start_line: 11, end_line: 11 },
      status: "failed",
      error: null,
      findings: [],
      dropped: [],
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: null,
      duration_ms: 3200,
    },
  };
}

type Call = { method: string; path: string; body?: unknown };

function mockApi(evalCase: EvalCase, calls: Call[], patchError?: Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      if (path === "/agents/ag1/eval-cases/c1" && method === "GET") return jsonResponse(evalCase);
      if (path === "/agents/ag1/eval-cases/c1" && method === "PATCH") return patchError ?? jsonResponse(evalCase);
      if (path === "/agents/ag1/eval-case-runs" && method === "POST") return jsonResponse(draftRun(evalCase));
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

const open = (onClose = () => {}) =>
  renderWithProviders(
    <EvalCaseEditorModal owner={agentOwner("ag1")} ownerName="Security Reviewer" caseId="c1" onClose={onClose} />,
  );

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("EvalCaseEditorModal", () => {
  it("keeps the controls and the JSON in sync, and blocks Save and Run case for a range off the diff", async () => {
    mockApi(savedCase(), []);
    open();
    const dialog = await screen.findByRole("dialog", { name: "Eval case · sql-injection" });
    const json = within(dialog).getByRole("textbox", { name: "Expected output" });
    const start = within(dialog).getByRole("spinbutton", { name: "Start line" });
    const end = within(dialog).getByRole("spinbutton", { name: "End line" });
    expect(start).toHaveValue(10);
    expect(end).toHaveValue(12);

    // JSON → controls.
    fireEvent.change(json, {
      target: { value: JSON.stringify({ ...savedCase().expectation, start_line: 11, end_line: 11 }) },
    });
    expect(start).toHaveValue(11);
    expect(end).toHaveValue(11);

    // Controls → JSON; moving the start past the end drags the end along.
    fireEvent.change(start, { target: { value: "13" } });
    expect(json).toHaveDisplayValue(/"start_line": 13/);
    expect(json).toHaveDisplayValue(/"end_line": 13/);
    expect(within(dialog).getByText("The expected range must include a line the diff adds (src/a.ts).")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Run case" })).toBeDisabled();

    // Invalid JSON disables the controls until the text parses again.
    fireEvent.change(json, { target: { value: "{ nope" } });
    expect(start).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: "Must find" })).toBeDisabled();
  });

  it("runs an edited saved case as a draft (nothing stored) and shows its outcome", async () => {
    const calls: Call[] = [];
    mockApi(savedCase(), calls);
    const user = userEvent.setup();
    open();
    const dialog = await screen.findByRole("dialog", { name: "Eval case · sql-injection" });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: "End line" }), { target: { value: "11" } });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: "Start line" }), { target: { value: "11" } });

    await user.click(within(dialog).getByRole("button", { name: "Run case" }));
    expect((await within(dialog).findByText(/Last run failed/)).parentElement).toHaveTextContent(
      "Last run failed · expected ≥ 1 finding at src/a.ts:11, got 0 · 3.2s · —",
    );
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/agents/ag1/eval-case-runs");
    expect(post?.body).toEqual({
      name: "sql-injection",
      expectation: { ...savedCase().expectation, start_line: 11, end_line: 11 },
      input: { diff: DIFF, pr: { title: "Add query", description: "" } },
    });
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);

    fireEvent.change(within(dialog).getByRole("spinbutton", { name: "End line" }), { target: { value: "12" } });
    // editing the expectation clears the draft's result: it described the draft that ran, not this one
    expect(within(dialog).queryByText(/Last run failed/)).toBeNull();
  });

  it("shows a case built from a finding as frozen input and names the field of a 422 on save", async () => {
    const calls: Call[] = [];
    mockApi(
      savedCase({
        source: { finding_id: "f1", review_id: "r1", pr_id: "p1", repo: "acme/x", pr_number: 4, decision: "accepted" },
      }),
      calls,
      jsonResponse({ error: { code: "invalid_expectation", message: "line out of range", details: { field: "expectation.start_line" } } }, 422),
    );
    const user = userEvent.setup();
    const onClose = vi.fn();
    open(onClose);
    const dialog = await screen.findByRole("dialog", { name: "Eval case · sql-injection" });
    expect(within(dialog).getByText("Built from a finding: its input is frozen.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: "Unified diff" })).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The expectation is not valid (expectation.start_line): line out of range",
    );
    expect(onClose).not.toHaveBeenCalled();
    // A frozen input is never sent.
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).not.toHaveProperty("input"));
  });
});
