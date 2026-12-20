import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, RunTrace } from "@devdigest/shared";
import messages from "../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

const SECTION = "## Project context\n\nTrusted note.\n\n<untrusted_spec path=\"specs/a.md\">\nFull injected document text\n</untrusted_spec>";

function makeTrace(over: Partial<RunTrace> = {}): RunTrace {
  return {
    config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 1, source: "local" },
    stats: { duration_ms: 1000, tokens_in: 100, tokens_out: 10, findings: 0, grounding: "0/0 passed", cost_usd: null },
    prompt_assembly: { system: "sys", skills: null, memory: null, specs: SECTION, user: "diff" },
    tool_calls: [],
    raw_output: "",
    memory_pulled: [],
    specs_read: [],
    log: [],
    ...over,
  };
}

/** `findings: null` renders the body the way a page without the run's findings does (prop omitted). */
function renderBody(trace: RunTrace, findings: FindingRecord[] | null = []) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <TraceBody trace={trace} findings={findings ?? undefined} />
    </NextIntlClientProvider>,
  );
}

/** A CI run's trace as the CI ingest stores it (CI-AC36). */
const CI_CONFIG: RunTrace["config"] = {
  agent: "Security",
  version: "3",
  provider: "openrouter",
  model: "m-1",
  pr: 7,
  source: "ci",
  commit_sha: "0123456789abcdef0123456789abcdef01234567",
  config_sha: "b".repeat(40),
  runner_version: "1.2.3",
  dependencies: { reviewer_core: "0.4.0", node: "22.1.0" },
  repository: "acme/widgets",
  actions_run_url: "https://github.com/acme/widgets/actions/runs/9001",
};

afterEach(cleanup);

describe("TraceBody project context", () => {
  it("Specs read lists path, tokens and status for SpecRead entries", () => {
    renderBody(
      makeTrace({
        specs_read: [
          { path: "specs/a.md", tokens: 1200, status: "used" },
          { path: "docs/big.md", tokens: 300, status: "truncated" },
          { path: "docs/gone.md", tokens: 0, status: "skipped_missing" },
        ],
      }),
    );
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("≈ 1,200 tokens")).toBeInTheDocument();
    expect(screen.getByText("used")).toBeInTheDocument();
    expect(screen.getByText("truncated")).toBeInTheDocument();
    expect(screen.getByText("skipped — missing")).toBeInTheDocument();
  });

  it("legacy string entries render the path only", () => {
    renderBody(makeTrace({ specs_read: ["specs/old.md"] }));
    expect(screen.getByText("specs/old.md")).toBeInTheDocument();
    expect(screen.queryByText(/tokens$/)).not.toBeInTheDocument();
    expect(screen.queryByText("used")).not.toBeInTheDocument();
  });

  it("Prompt assembly shows a Project context — attached specs (untrusted) block that expands to the full text", async () => {
    const user = userEvent.setup();
    renderBody(makeTrace());
    await user.click(screen.getByRole("button", { name: /Prompt assembly/ }));
    const toggle = screen.getByRole("button", { name: "Project context — attached specs (untrusted)" });
    expect(screen.queryByText(/Full injected document text/)).not.toBeInTheDocument();
    await user.click(toggle);
    const pre = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(pre).not.toBeNull();
    expect(within(pre as HTMLElement).getByText(/Full injected document text/)).toBeInTheDocument();
    expect(pre?.textContent).toBe(SECTION);
  });
});

describe("TraceBody run observability", () => {
  it("shows model calls, the grounding gate, suppressed findings, recorded tokens and the Memory block; legacy traces show none", async () => {
    const user = userEvent.setup();
    renderBody(
      makeTrace({
        memory_pulled: [{ id: "m1", scope: "repo", kind: "convention", text: "rate-limit public endpoints" }],
        prompt_tokens: { system: 11, memory: 22, user: 33 },
        calls: [
          { label: "chunk 1/2", tokens_in: 800, tokens_out: 120, cost_usd: 0.0021, ms: 1400 },
          { label: "chunk 2/2", tokens_in: 500, tokens_out: 90, cost_usd: null, ms: 900 },
        ],
        grounding_dropped: [
          { title: "Ghost line", file: "src/a.ts", start_line: 4, end_line: 6, reason: "line not in diff" },
        ],
        suppressed: [
          { title: "Use const", severity: "WARNING", file: "src/b.ts", start_line: 9, memory_id: "mem-7" },
          // traces stored before the severity was recorded
          { title: "Old one", file: "src/c.ts", start_line: 2, memory_id: "mem-8" },
        ],
        stats: { duration_ms: 1000, tokens_in: 100, tokens_out: 10, findings: 1, grounding: "1/2 passed", cost_usd: null },
      }),
    );

    expect(screen.getByText("Model calls")).toBeInTheDocument();
    expect(screen.getByText("chunk 1/2")).toBeInTheDocument();
    expect(screen.getByText("800→120")).toBeInTheDocument();
    expect(screen.getByText("$0.002")).toBeInTheDocument();
    expect(screen.getByText("900 ms")).toBeInTheDocument();
    // An unknown call cost is "—", never $0.
    expect(within(screen.getByText("chunk 2/2").parentElement as HTMLElement).getByText("—")).toBeInTheDocument();

    expect(screen.getByText("Grounding")).toBeInTheDocument();
    expect(screen.getAllByText("1/2 passed")).toHaveLength(2); // Stats badge + Grounding section
    expect(screen.getByText("Ghost line")).toBeInTheDocument();
    expect(screen.getByText("line not in diff")).toBeInTheDocument();

    expect(screen.getByText("Suppressed")).toBeInTheDocument();
    expect(screen.getByText("src/b.ts:9")).toBeInTheDocument();
    expect(screen.getByText("memory mem-7")).toBeInTheDocument();
    // the suppressed finding's severity is shown in its colour; an older entry without one shows none
    const suppressedRow = screen.getByText("Use const").closest("div") as HTMLElement;
    expect(within(suppressedRow).getByText("WARNING")).toHaveStyle({ color: "var(--warn)" });
    const oldRow = screen.getByText("Old one").closest("div") as HTMLElement;
    expect(within(oldRow).queryByText(/CRITICAL|WARNING|SUGGESTION/)).not.toBeInTheDocument();

    expect(screen.getByText("1 item")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Prompt assembly/ }));
    expect(screen.getByText("~22 tokens")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Memory (dynamic)" }));
    expect(screen.getByText("[convention · repo] rate-limit public endpoints")).toBeInTheDocument();

    cleanup();
    renderBody(makeTrace());
    expect(screen.queryByText("Model calls")).not.toBeInTheDocument();
    expect(screen.queryByText("Grounding")).not.toBeInTheDocument();
    expect(screen.queryByText("Suppressed")).not.toBeInTheDocument();
  });
});

describe("TraceBody configuration of a CI run (CI-AC36)", () => {
  it("shows source CI, manifest version, short commit, runner and dependency versions and the Actions run", () => {
    renderBody(makeTrace({ config: CI_CONFIG }));

    // the CI provenance rows, next to model and provider
    expect(screen.getByText("Source")).toBeInTheDocument();
    expect(screen.getByText("CI")).toBeInTheDocument();
    expect(screen.getByText("Manifest version")).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("m-1")).toBeInTheDocument();
    expect(screen.getByText("openrouter")).toBeInTheDocument();
    // the short head commit, with the full SHA on hover
    expect(screen.getByText("0123456")).toHaveAttribute("title", CI_CONFIG.commit_sha);
    expect(screen.getByText("1.2.3")).toBeInTheDocument();
    expect(screen.getByText("reviewer_core 0.4.0 · node 22.1.0")).toBeInTheDocument();
    const actions = screen.getByRole("link", { name: "Open on GitHub Actions" });
    expect(actions).toHaveAttribute("href", "https://github.com/acme/widgets/actions/runs/9001");
    expect(actions).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("never links a stored run URL that is not on github.com, and shows no CI rows for a local run", () => {
    renderBody(makeTrace({ config: { ...CI_CONFIG, actions_run_url: "javascript:alert(1)", dependencies: null } }));
    // an unsafe link is not rendered; missing values are a dash
    expect(screen.queryByRole("link", { name: "Open on GitHub Actions" })).not.toBeInTheDocument();
    expect(screen.getByText("Actions run")).toBeInTheDocument();

    cleanup();
    renderBody(makeTrace());
    // a local run keeps the plain configuration
    expect(screen.queryByText("Source")).not.toBeInTheDocument();
    expect(screen.queryByText("Manifest version")).not.toBeInTheDocument();
  });

  it("lists the Findings section only when the caller has the run's findings", () => {
    renderBody(makeTrace(), null);
    // a run opened by id only (?trace=) has no findings to list, so no misleading "No findings"
    expect(screen.queryByText("Findings")).not.toBeInTheDocument();
    cleanup();
    renderBody(makeTrace(), []);
    expect(screen.getByText("No findings for this run.")).toBeInTheDocument();
  });
});
