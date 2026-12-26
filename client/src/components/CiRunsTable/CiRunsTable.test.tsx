import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import type { CiRun } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { CiRunsTable } from "./CiRunsTable";

/** 2026-06-01 08:42 in the machine's own time zone, so the expected text does not depend on TZ. */
const RAN_AT = new Date(2026, 5, 1, 8, 42).toISOString();

function ciRun(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "ci1",
    run_id: "run1",
    agent_id: "ag1",
    agent_name: "Security Reviewer",
    repo: "acme/payments-api",
    pr_number: 482,
    pr_title: "Add rate limiting to public API endpoints",
    head_sha: "a".repeat(40),
    ran_at: RAN_AT,
    duration_s: 7,
    status: "succeeded",
    error_kind: null,
    verdict: "request_changes",
    gate_triggered: true,
    findings: { critical: 2, warning: 1, suggestion: 0 },
    findings_count: 3,
    cost_usd: 0.07,
    source: "gha",
    actions_run_url: "https://github.com/acme/payments-api/actions/runs/99",
    ...over,
  };
}

const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

describe("CiRunsTable", () => {
  it("shows every CI-AC20 column for a run, with trace and Actions links", () => {
    renderWithProviders(
      <CiRunsTable
        runs={[
          ciRun(),
          ciRun({
            id: "ci2",
            run_id: "run2",
            pr_number: 471,
            pr_title: "Refactor invoice PDF renderer",
            agent_name: "—",
            status: "failed",
            verdict: null,
            duration_s: null,
            findings: { critical: 0, warning: 0, suggestion: 0 },
            findings_count: 0,
            cost_usd: null,
            actions_run_url: "javascript:alert(1)",
          }),
        ]}
      />,
    );

    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual([
      "Timestamp",
      "Pull request",
      "Agent",
      "Source",
      "Dur.",
      "Findings",
      "Cost",
      "Status",
      "Links",
    ]);

    // The succeeded run: absolute timestamp, repo above "#N title", agent, source badge, numbers, links.
    const ok = rowOf("Add rate limiting to public API endpoints");
    expect(within(ok).getByText("2026-06-01 08:42")).toBeInTheDocument();
    expect(within(ok).getByText("acme/payments-api")).toBeInTheDocument();
    expect(within(ok).getByText("#482")).toBeInTheDocument();
    expect(within(ok).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(ok).getByText("GitHub Actions")).toBeInTheDocument();
    expect(within(ok).getByText("7s")).toBeInTheDocument();
    expect(within(ok).getByText("Critical").parentElement).toHaveTextContent("2");
    expect(within(ok).getByText("Warning").parentElement).toHaveTextContent("1");
    expect(within(ok).queryByText("Suggestion")).not.toBeInTheDocument();
    expect(within(ok).getByText("$0.07")).toBeInTheDocument();
    expect(within(ok).getByText("Changes requested")).toBeInTheDocument();
    expect(within(ok).getByText("Succeeded")).toBeInTheDocument();
    expect(within(ok).getByRole("link", { name: "Trace of #482" })).toHaveAttribute("href", "?trace=run1");
    const actions = within(ok).getByRole("link", { name: /Actions run of #482/ });
    expect(actions).toHaveAttribute("href", "https://github.com/acme/payments-api/actions/runs/99");
    expect(actions).toHaveAttribute("target", "_blank");

    // The failed run: unknown values are "—", and a non-GitHub Actions URL is never rendered as a link.
    const failed = rowOf("Refactor invoice PDF renderer");
    expect(within(failed).getByText("Failed")).toBeInTheDocument();
    expect(within(failed).getAllByText("—")).toHaveLength(4); // agent (deleted), dur., findings, cost (no verdict line when unknown)
    expect(within(failed).getByRole("link", { name: "Trace of #471" })).toHaveAttribute(
      "href",
      "?trace=run2",
    );
    expect(within(failed).queryByRole("link", { name: /Actions run/ })).not.toBeInTheDocument();
  });

  it("hides the Agent column on an agent's own CI tab and renders PR titles as plain text", () => {
    renderWithProviders(
      <CiRunsTable
        runs={[ciRun({ pr_title: "<script>alert(1)</script>", status: "no_findings" })]}
        showAgent={false}
      />,
    );

    expect(screen.queryByRole("columnheader", { name: "Agent" })).not.toBeInTheDocument();
    expect(screen.queryByText("Security Reviewer")).not.toBeInTheDocument();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getByText("No findings")).toBeInTheDocument();
  });
});
