import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { EvalCaseLastResult, EvalCaseRun } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { renderWithProviders } from "@/test/utils";
import { EvalCaseRunBanner } from "./EvalCaseRunBanner";
import { outcomeFromLastResult, outcomeFromRun } from "./helpers";

const finding = (matches: boolean) => ({
  file: "src/config.ts",
  start_line: 12,
  end_line: 12,
  severity: "CRITICAL" as const,
  category: "security" as const,
  title: "Hardcoded key",
  matches,
});

const run: EvalCaseRun = {
  run_id: null,
  case_id: null,
  agent_id: "ag1",
  agent_name: "Security Reviewer",
  agent_version: 3,
  provider: "openai",
  model: "gpt-4.1",
  started_at: "2026-12-14T10:00:00Z",
  finished_at: "2026-12-14T10:00:02Z",
  result: {
    case_id: "draft",
    case_name: "stripe-key-leak",
    expectation: { type: "must_find", file: "src/config.ts", start_line: 12, end_line: 12, severity: null, category: null, title: null },
    status: "passed",
    error: null,
    // Only findings at the expected location count as "got".
    findings: [finding(true), { ...finding(false), start_line: 40, end_line: 40 }],
    dropped: [],
    tokens_in: 900,
    tokens_out: 120,
    cost_usd: 0.02,
    duration_ms: 1800,
  },
};

const last = (over: Partial<EvalCaseLastResult>): EvalCaseLastResult => ({
  run_id: "r1",
  status: "failed",
  error: null,
  matches: 2,
  findings: 3,
  duration_ms: 42_000,
  cost_usd: null,
  finished_at: "2026-12-14T10:00:00Z",
  ...over,
});

const noFlag = { type: "must_not_flag", file: "src/a.ts", start_line: 3, end_line: 5 } as const;

describe("EvalCaseRunBanner", () => {
  it("states each outcome in words: passed run, failed must_not_flag with unknown cost, errored reason", () => {
    const { unmount } = renderWithProviders(
      <EvalCaseRunBanner view={{ state: "result", outcome: outcomeFromRun(run) }} />,
    );
    // The success line names the outcome, the expectation, the matches, the time and the cost.
    expect(screen.getByText(/Last run passed/).parentElement).toHaveTextContent(
      "Last run passed · expected ≥ 1 finding at src/config.ts:12, got 1 · 1.8s · $0.02",
    );
    unmount();

    const failed = renderWithProviders(
      <EvalCaseRunBanner view={{ state: "result", outcome: outcomeFromLastResult(last({}), noFlag) }} />,
    );
    expect(screen.getByText(/Last run failed/).parentElement).toHaveTextContent(
      "Last run failed · expected 0 findings at src/a.ts:3-5, got 2 · 42s · —",
    );
    failed.unmount();

    renderWithProviders(
      <EvalCaseRunBanner
        view={{ state: "result", outcome: outcomeFromLastResult(last({ status: "errored", error: "timeout" }), noFlag) }}
      />,
    );
    expect(screen.getByText(/Last run errored/).parentElement).toHaveTextContent("Last run errored · Timed out");
  });

  it("announces a run in flight as status and a failed call as alert with the API reason", () => {
    const { unmount } = renderWithProviders(<EvalCaseRunBanner view={{ state: "running" }} />);
    expect(screen.getAllByRole("status").some((el) => el.textContent === "Running case…")).toBe(true);
    unmount();

    renderWithProviders(
      <EvalCaseRunBanner
        view={{ state: "error", error: new ApiError("no key", 500, "config_error") }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t run the case · No API key is configured for the model provider.",
    );
  });
});
