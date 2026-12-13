import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalCasePreview } from "@devdigest/shared";
import { renderWithProviders, jsonResponse } from "@/test/utils";
import { EvalCasePreviewModal } from "./EvalCasePreviewModal";
import { touchesAddedLine } from "./helpers";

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
const errBody = (code: string, message: string, details?: unknown) => ({ error: { code, message, details } });

describe("touchesAddedLine", () => {
  it("counts only added lines in new-file numbering", () => {
    expect(touchesAddedLine(DIFF, "src/config.ts", 11, 11)).toBe(true);
    expect(touchesAddedLine(DIFF, "src/config.ts", 10, 10)).toBe(false);
    expect(touchesAddedLine(DIFF, "src/config.ts", 12, 20)).toBe(false);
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
});
