import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCasePreview, EvalCaseRun } from "@devdigest/shared";
import { touchesAddedLine } from "@/lib/evalDiff";
import { renderWithProviders, jsonResponse } from "@/test/utils";
import { EvalCasePreviewModal } from "./EvalCasePreviewModal";

const DIFF = ["--- a/src/config.ts", "+++ b/src/config.ts", "@@ -10,3 +10,4 @@", " a", "+b", " c", " d"].join("\n");

function preview(over: Partial<EvalCasePreview> = {}, type: "must_find" | "must_not_flag" = "must_find"): EvalCasePreview {
  return {
    agent: { id: "ag1", name: "Security Reviewer" },
    draft: {
      name: "stripe-key-leak",
      expectation: { type, file: "src/config.ts", start_line: 11, end_line: 11, severity: null, category: null, title: null },
      input: { diff: DIFF, files: ["src/config.ts"], pr: { title: "PR title", description: "PR body" } },
      source: { finding_id: "f1", review_id: "r1", pr_id: "p1", repo: "acme/x", pr_number: 1, decision: "accepted" },
    },
    needs_confirmation: type === "must_not_flag",
    existing_case_id: null,
    warnings: [],
    ...over,
  };
}

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const save = () => screen.getByRole("button", { name: "Save eval case" });
const runCase = () => screen.getByRole("button", { name: "Run case" });
const isRunCall = (url: unknown) => String(url).includes("/findings/f1/eval-case-run");

function caseRun(): EvalCaseRun {
  const d = preview().draft;
  return {
    run_id: null,
    case_id: null,
    agent_id: "ag1",
    agent_name: "Security Reviewer",
    agent_version: 2,
    provider: "openai",
    model: "gpt-4.1",
    started_at: "2026-12-14T10:00:00Z",
    finished_at: "2026-12-14T10:00:02Z",
    result: {
      case_id: "draft",
      case_name: d.name,
      expectation: { ...d.expectation, type: "must_find" },
      status: "passed",
      error: null,
      findings: [
        { file: "src/config.ts", start_line: 11, end_line: 11, severity: "CRITICAL", category: "security", title: "Key", matches: true },
      ],
      dropped: [],
      tokens_in: 800,
      tokens_out: 90,
      cost_usd: 0.02,
      duration_ms: 1800,
    },
  };
}
const errBody = (code: string, message: string, details?: unknown) => ({ error: { code, message, details } });

describe("touchesAddedLine", () => {
  it("counts only added lines in new-file numbering", () => {
    expect(touchesAddedLine(DIFF, "src/config.ts", 11, 11)).toBe(true);
    expect(touchesAddedLine(DIFF, "src/config.ts", 10, 10)).toBe(false);
    expect(touchesAddedLine(DIFF, "src/config.ts", 12, 20)).toBe(false);
    // Only the named file's added lines count.
    expect(touchesAddedLine(DIFF, "src/other.ts", 11, 11)).toBe(false);
  });
});

describe("EvalCasePreviewModal", () => {
  it("accepted finding: shows draft with tabs, POSTs nothing until Save (EP-AC2)", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? jsonResponse({ id: "c1", agent_id: "ag1" }, 201) : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={onClose} />);
    expect(await screen.findByDisplayValue("stripe-key-leak")).toBeInTheDocument();
    for (const tab of ["Diff", "Files", "PR meta"]) expect(screen.getByRole("button", { name: tab })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Expectation/ })).toHaveDisplayValue(/"must_find"/);
    expect(posts()).toHaveLength(0);
    expect(save()).toBeEnabled();
    await user.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts()).toHaveLength(1);
    expect(String(posts()[0]?.[0])).toContain("/findings/f1/eval-case");
  });

  it("dismissed finding: Draft must_not_flag needs the confirmation (EP-AC4)", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => jsonResponse(preview({}, "must_not_flag")));
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    expect(await screen.findByText("Draft")).toBeInTheDocument();
    expect(save()).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "The agent must not flag this location" }));
    expect(save()).toBeEnabled();
  });

  it("invalid JSON or a range off the diff disables Save; a 422 field error shows inline (EP-AC5)", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? jsonResponse(errBody("invalid_expectation", "line out of range", { field: "start_line" }), 422)
        : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    const box = await screen.findByRole("textbox", { name: /Expectation/ });
    fireEvent.change(box, { target: { value: "{ nope" } });
    expect(save()).toBeDisabled();
    fireEvent.change(box, { target: { value: JSON.stringify({ ...preview().draft.expectation, start_line: 13, end_line: 13 }) } });
    expect(save()).toBeDisabled();
    fireEvent.change(box, { target: { value: JSON.stringify(preview().draft.expectation) } });
    expect(save()).toBeEnabled();
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("start_line: line out of range");
  });

  it("an existing case is named and linked; a 409 on save shows it (EP-AC21)", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => jsonResponse(preview({ existing_case_id: "c9" })));
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    const link = await screen.findByRole("link", { name: "Open existing case" });
    expect(link).toHaveAttribute("href", "/agents/ag1?tab=evals");
    expect(save()).toBeDisabled();
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? jsonResponse(errBody("case_exists", "exists", { existing_case_id: "c9" }), 409)
        : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Save eval case" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("An eval case already exists for this finding.");
    expect(screen.getByRole("link", { name: "Open existing case" })).toHaveAttribute("href", "/agents/ag1?tab=evals");
  });

  it("a 422 preview reason is shown with role=alert (EP-AC22)", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(errBody("untriaged", "x"), 422));
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Accept or dismiss the finding first.");
  });

  it("Run case runs the draft without saving and shows the outcome line, even for an unconfirmed must_not_flag", async () => {
    const user = userEvent.setup();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && isRunCall(url)) {
        await gate;
        return jsonResponse(caseRun());
      }
      return jsonResponse(preview({}, "must_not_flag"));
    });
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    expect(await screen.findByText("Draft")).toBeInTheDocument();
    // Saving still needs the confirmation; running stores nothing, so it does not.
    expect(save()).toBeDisabled();
    expect(runCase()).toBeEnabled();

    await user.click(runCase());
    expect(await screen.findByText("Running case…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    release();

    expect((await screen.findByText(/Last run passed/)).parentElement).toHaveTextContent(
      "Last run passed · expected ≥ 1 finding at src/config.ts:11, got 1 · 1.8s · $0.02",
    );
    expect(posts()).toHaveLength(1);
    expect(String(posts()[0]?.[0])).toContain("/findings/f1/eval-case-run");
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toEqual({
      name: "stripe-key-leak",
      expectation: preview({}, "must_not_flag").draft.expectation,
    });
    // The save endpoint was never called.
    expect(fetchMock.mock.calls.some(([url]) => /\/findings\/f1\/eval-case$/.test(new URL(String(url)).pathname))).toBe(
      false,
    );
  });

  it("editing the expectation clears the last Run case result", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" && isRunCall(url) ? jsonResponse(caseRun()) : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Run case" }));
    // the result of the draft that ran is shown
    expect(await screen.findByText(/Last run passed/)).toBeInTheDocument();

    const json = screen.getByRole("textbox", { name: /Expectation/ });
    await user.type(json, " ");
    // once the expectation text changes, that result no longer describes the draft, so it disappears
    expect(screen.queryByText(/Last run passed/)).not.toBeInTheDocument();
    // Run case is available again for the edited draft
    expect(runCase()).toBeEnabled();

    await user.click(runCase());
    expect(await screen.findByText(/Last run passed/)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "-x");
    // editing the name clears it too
    expect(screen.queryByText(/Last run passed/)).not.toBeInTheDocument();
  });

  it("editing during a running draft keeps Run case disabled until it settles", async () => {
    const user = userEvent.setup();
    let settle: (value: Response) => void = () => {};
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" && isRunCall(url)
        ? new Promise<Response>((resolve) => {
            settle = resolve;
          })
        : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Run case" }));
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "-x");
    // the run is still in flight, so the button stays disabled and no second paid run can start
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    // exactly one run request went out
    expect(posts().filter(([url]) => isRunCall(url))).toHaveLength(1);

    settle(await jsonResponse(caseRun()));
    // once it settles Run case is available again for the edited draft
    await waitFor(() => expect(runCase()).toBeEnabled());
    // and the result of the old draft is not shown for the edited one
    expect(screen.queryByText(/Last run passed/)).not.toBeInTheDocument();
  });

  it("Run case is disabled for invalid JSON or a range off the diff, and a 500 config_error shows as an alert", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" && isRunCall(url)
        ? jsonResponse(errBody("config_error", "no key"), 500)
        : jsonResponse(preview()),
    );
    renderWithProviders(<EvalCasePreviewModal findingId="f1" onClose={() => {}} />);
    const box = await screen.findByRole("textbox", { name: /Expectation/ });
    fireEvent.change(box, { target: { value: "{ nope" } });
    expect(runCase()).toBeDisabled();
    fireEvent.change(box, { target: { value: JSON.stringify({ ...preview().draft.expectation, start_line: 13, end_line: 13 }) } });
    expect(runCase()).toBeDisabled();
    fireEvent.change(box, { target: { value: JSON.stringify(preview().draft.expectation) } });
    expect(runCase()).toBeEnabled();

    await user.click(runCase());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t run the case · No API key is configured for the model provider.",
    );
  });
});
