import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";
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

function renderBody(trace: RunTrace) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <TraceBody trace={trace} findings={[]} />
    </NextIntlClientProvider>,
  );
}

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
