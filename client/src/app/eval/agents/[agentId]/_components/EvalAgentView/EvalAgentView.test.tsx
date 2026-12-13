import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalRunSummary } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { EvalAgentView } from "./EvalAgentView";

vi.mock("@/components/app-shell/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("recharts", async (orig) => {
  const m = await orig<typeof import("recharts")>();
  return { ...m, ResponsiveContainer: () => <div data-testid="chart" /> };
});

const metrics = (recall: number) => ({
  recall,
  precision: 0.9,
  citation_pass_rate: 0.75,
  passed: 17,
  scored: 20,
  errored: 0,
  must_find_total: 10,
  must_not_flag_total: 10,
  findings_kept: 30,
  invalid_citations: 1,
});
const run = (id: string, version: number, recall: number, status = "completed", day = 10): EvalRunSummary =>
  ({
    id,
    agent_id: "a1",
    agent_name: "Sec",
    status,
    error: null,
    started_at: `2026-12-${day}T10:00:00Z`,
    finished_at: null,
    progress: { done: 1, total: 2 },
    agent_version: version,
    provider: "openai",
    model: "gpt-x",
    dataset: { version: "a".repeat(64), short: "abcdef12", cases: 20 },
    metrics: status === "running" ? null : metrics(recall),
    cost_usd: 0.01,
    tokens_in: 1,
    tokens_out: 1,
    duration_ms: 65000,
  }) as EvalRunSummary;

const agent = { id: "a1", name: "Security agent", provider: "openai", model: "gpt-x" };
const comparison = {
  base: run("r1", 1, 0.7, "completed", 10),
  head: run("r2", 2, 0.8, "completed", 11),
  delta: { recall: 0.1, precision: 0, citation_pass_rate: 0, cost_usd: 0, duration_ms: 0 },
  same_dataset: true,
  dataset_diff: { added: [], removed: [], changed: [] },
  transitions: [],
  config_diff: {
    provider: null,
    model: null,
    strategy: null,
    skills: { added: [], removed: [], version_changed: [] },
    system_prompt: [
      { op: "equal", text: "Be strict." },
      { op: "remove", text: "Old rule" },
      { op: "add", text: "New rule" },
    ],
  },
};

function mockApi(
  runs: EvalRunSummary[],
  cases: unknown[] = [{ id: "c1" }],
  extra: { callout?: unknown; comparison?: unknown } = {},
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/eval-runs/compare")) return jsonResponse(extra.comparison ?? comparison);
      if (url.includes("/eval-runs")) return jsonResponse({ runs, callout: extra.callout ?? null });
      if (url.includes("/eval-cases")) return jsonResponse(cases);
      return jsonResponse(agent);
    }),
  );
}

describe("EvalAgentView", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("shows tiles, history rows newest first and Compare only with 2 finished runs; compare modal shows deltas and prompt diff", async () => {
    mockApi([run("r2", 2, 0.8, "completed", 11), run("r1", 1, 0.7, "completed", 10), run("r3", 3, 0, "running", 12)]);
    const user = userEvent.setup();
    renderWithProviders(<EvalAgentView agentId="a1" />);

    expect(await screen.findByRole("heading", { name: "Security agent" })).toBeInTheDocument();
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1]!).getByText("80%")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("17/20")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("abcdef12")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("1m 05s")).toBeInTheDocument();
    expect(screen.getByText("▲ 10 pts")).toBeInTheDocument();

    const compare = screen.getByRole("button", { name: "Compare" });
    expect(compare).toBeDisabled();
    const boxes = screen.getAllByRole("checkbox", { name: /^Select run v\d, / });
    await user.click(boxes[0]!);
    await user.click(boxes[2]!); // running run
    expect(compare).toBeDisabled();
    await user.click(boxes[2]!);
    await user.click(boxes[1]!);
    expect(compare).toBeEnabled();

    await user.click(compare);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Compare v1 → v2/)).toBeInTheDocument();
    expect(within(dialog).getByText("▲ 10 pts")).toBeInTheDocument();
    expect(within(dialog).getByText(/Added line/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Removed line/)).toBeInTheDocument();
    expect(within(dialog).getByText("Old rule")).toBeInTheDocument();
  });

  it("shows the empty state and no metric values for an agent with no runs", async () => {
    mockApi([], []);
    renderWithProviders(<EvalAgentView agentId="a1" />);
    expect(await screen.findByText(/no eval cases/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });

  it("callout shows metric, direction, points and both versions, and names only changed cases (EP-AC30)", async () => {
    const runs = [run("r2", 2, 0.8, "completed", 11), run("r1", 1, 0.7, "completed", 10)];
    mockApi(runs, [{ id: "c1" }], {
      callout: {
        metric: "precision",
        delta_pts: -2,
        base_version: 1,
        head_version: 2,
        transitions: [{ case_name: "SQL injection", from: "passed", to: "failed" }],
      },
    });
    renderWithProviders(<EvalAgentView agentId="a1" />);
    const banner = (await screen.findByText(/dipped|rose/)).closest("[role=status]") as HTMLElement;
    expect(banner).toHaveTextContent("Precision dipped 2 pts on v2, from v1.");
    expect(banner).toHaveTextContent("▼");
    expect(banner).toHaveTextContent("SQL injection (passed → failed)");
  });

  it("callout without changed cases names none, and a null callout renders no banner (EP-AC30)", async () => {
    const runs = [run("r2", 2, 0.8, "completed", 11), run("r1", 1, 0.7, "completed", 10)];
    mockApi(runs, [{ id: "c1" }], {
      callout: { metric: "recall", delta_pts: 4, base_version: 1, head_version: 2, transitions: [] },
    });
    const first = renderWithProviders(<EvalAgentView agentId="a1" />);
    const banner = (await screen.findByText(/dipped|rose/)).closest("[role=status]") as HTMLElement;
    expect(banner).toHaveTextContent("Recall rose 4 pts");
    expect(banner).not.toHaveTextContent(/Cases whose outcome changed/);
    first.unmount();

    mockApi(runs);
    renderWithProviders(<EvalAgentView agentId="a1" />);
    await screen.findByRole("table");
    expect(screen.queryByText(/dipped|rose/)).not.toBeInTheDocument();
  });

  it("Compare of runs on different datasets or configs lists the case, config and outcome changes (EP-AC27)", async () => {
    const runs = [run("r2", 2, 0.8, "completed", 11), run("r1", 1, 0.7, "completed", 10)];
    mockApi(runs, [{ id: "c1" }], {
      comparison: {
        ...comparison,
        same_dataset: false,
        dataset_diff: { added: ["New case"], removed: ["Old case"], changed: ["Edited case"] },
        transitions: [{ case_id: "c9", case_name: "Edited case", base: "passed", head: "failed" }],
        config_diff: {
          ...comparison.config_diff,
          model: ["gpt-a", "gpt-b"],
          skills: { added: ["lint"], removed: [], version_changed: [{ name: "sec", base: 1, head: 2 }] },
        },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<EvalAgentView agentId="a1" />);
    for (const box of await screen.findAllByRole("checkbox", { name: /^Select run v\d, / })) await user.click(box);
    await user.click(screen.getByRole("button", { name: "Compare" }));
    const dialog = await screen.findByRole("dialog");
    const warning = await within(dialog).findByRole("alert");
    expect(within(warning).getByText("New case")).toBeInTheDocument();
    expect(within(warning).getByText("Old case")).toBeInTheDocument();
    expect(within(warning).getAllByText("Edited case")).toHaveLength(1);
    expect(within(warning).getByText("Model: gpt-a → gpt-b")).toBeInTheDocument();
    expect(within(warning).getByText("Skill added: lint")).toBeInTheDocument();
    expect(within(warning).getByText("Skill sec: v1 → v2")).toBeInTheDocument();
    expect(within(warning).getByText("Edited case: passed → failed")).toBeInTheDocument();
  });

  it("Compare shows no warning section when the dataset and config are unchanged (EP-AC27)", async () => {
    mockApi([run("r2", 2, 0.8, "completed", 11), run("r1", 1, 0.7, "completed", 10)]);
    const user = userEvent.setup();
    renderWithProviders(<EvalAgentView agentId="a1" />);
    for (const box of await screen.findAllByRole("checkbox", { name: /^Select run v\d, / })) await user.click(box);
    await user.click(screen.getByRole("button", { name: "Compare" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Old rule");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });
});
