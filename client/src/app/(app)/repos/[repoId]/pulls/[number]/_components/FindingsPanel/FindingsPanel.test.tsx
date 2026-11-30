import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { type ApiCall, mockApi } from "@/test/mockApi";
import { renderWithProviders } from "@/test/utils";
import messages from "@messages/en/prReview.json";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/lib/repoContext", () => ({ useActiveRepo: () => ({ repoId: "repo-1" }) }));

import { useGlobalShortcuts } from "@/components/AppShell/useGlobalShortcuts";
import { FindingsPanel } from "./FindingsPanel";

/** The accept/dismiss requests the panel sent, as "action findingId". */
let calls: ApiCall[] = [];
const actions = () =>
  calls
    .filter((c) => c.method === "POST")
    .map((c) => c.path.replace(/^\/findings\/(.+)\/(accept|dismiss)$/, "$2 $1"));

beforeEach(() => {
  push.mockClear();
  // Any finding can be accepted or dismissed; the response body isn't used.
  const finding = { finding: {} };
  calls = mockApi({
    // The panel links file:line to GitHub at the PR's head commit.
    "GET /pulls/pr1": { id: "pr1", head_sha: "abc1234" },
    ...Object.fromEntries(
      ["f1", "a1", "a2", "b1", "b2"].flatMap((id) => [
        [`POST /findings/${id}/accept`, finding],
        [`POST /findings/${id}/dismiss`, finding],
      ]),
    ),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SECRET: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded secret",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A secret is committed.",
  suggestion: null,
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

const FINDINGS: FindingRecord[] = [SECRET];

describe("FindingsPanel (smoke)", () => {
  it("renders the toolbar + a finding card", () => {
    renderWithProviders(<FindingsPanel findings={FINDINGS} prId="pr1" />);
    expect(screen.getByText("Hide low confidence")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded secret")).toBeInTheDocument();
  });

  it("shows the empty state when nothing matches", () => {
    renderWithProviders(<FindingsPanel findings={[]} prId="pr1" />);
    expect(screen.getByText("No findings match")).toBeInTheDocument();
  });
});

function mk(id: string, severity: Severity, title: string, confidence = 0.9): FindingRecord {
  return { ...SECRET, id, severity, title, confidence };
}

// 2 CRITICAL · 3 WARNING (one low-confidence) · 1 SUGGESTION
const MIXED: FindingRecord[] = [
  mk("s1", "SUGGESTION", "Extract magic number"),
  mk("c1", "CRITICAL", "Hardcoded secret"),
  mk("w1", "WARNING", "Missing input validation"),
  mk("w2", "WARNING", "No rate limiting"),
  mk("w-low", "WARNING", "Possible race condition", 0.5),
  mk("c2", "CRITICAL", "SQL injection"),
];

const pill = (name: string) => screen.getByRole("button", { name });
const titles = () => MIXED.map((f) => f.title).filter((title) => screen.queryByText(title) !== null);

describe("FindingsPanel — severity counters + filter", () => {
  it("shows a counter per severity level, none active", () => {
    renderWithProviders(<FindingsPanel findings={MIXED} prId="pr1" />);
    for (const name of ["2 Critical", "3 Warning", "1 Suggestion"]) {
      expect(pill(name)).toHaveAttribute("aria-pressed", "false");
    }
    expect(titles()).toHaveLength(6);
  });

  it("clicking a level keeps only that level's findings, without any request", () => {
    renderWithProviders(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("2 Critical"));

    expect(titles()).toEqual(["Hardcoded secret", "SQL injection"]);
    expect(pill("2 Critical")).toHaveAttribute("aria-pressed", "true");
    expect(actions()).toEqual([]);
  });

  it("only one level is active: clicking another moves the filter", () => {
    renderWithProviders(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("2 Critical"));
    fireEvent.click(pill("3 Warning"));

    expect(pill("2 Critical")).toHaveAttribute("aria-pressed", "false");
    expect(pill("3 Warning")).toHaveAttribute("aria-pressed", "true");
    expect(titles()).toEqual(["Missing input validation", "No rate limiting", "Possible race condition"]);
  });

  it("clicking the active level again clears the filter", () => {
    renderWithProviders(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("1 Suggestion"));
    expect(titles()).toEqual(["Extract magic number"]);

    fireEvent.click(pill("1 Suggestion"));
    expect(titles()).toHaveLength(6);
    for (const name of ["2 Critical", "3 Warning", "1 Suggestion"]) {
      expect(pill(name)).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("works together with Hide low confidence: counts and list pass both conditions", () => {
    renderWithProviders(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(screen.getByRole("switch", { name: "Hide low confidence" }));
    expect(pill("2 Warning")).toBeInTheDocument();

    fireEvent.click(pill("2 Warning"));
    expect(titles()).toEqual(["Missing input validation", "No rate limiting"]);
  });

  it("shows 0 for a level with no findings and disables it", () => {
    renderWithProviders(
      <FindingsPanel findings={MIXED.filter((f) => f.severity !== "SUGGESTION")} prId="pr1" />,
    );
    expect(pill("0 Suggestion")).toBeDisabled();
    expect(pill("2 Critical")).toBeEnabled();
  });

  it("shows the empty state when the filters leave nothing, and the active level can still be cleared", () => {
    const findings = [mk("c1", "CRITICAL", "Hardcoded secret"), mk("s-low", "SUGGESTION", "Rename var", 0.4)];
    renderWithProviders(<FindingsPanel findings={findings} prId="pr1" />);

    fireEvent.click(pill("1 Suggestion"));
    fireEvent.click(screen.getByRole("switch"));

    expect(screen.getByText("No findings match")).toBeInTheDocument();
    expect(pill("0 Suggestion")).toBeEnabled();

    fireEvent.click(pill("0 Suggestion"));
    expect(screen.getByText("Hardcoded secret")).toBeInTheDocument();
  });
});

// Two runs' panels, as the Review runs list renders them when both accordions are open.
const RUN_A = [mk("a1", "CRITICAL", "Secret in config"), mk("a2", "WARNING", "Missing validation")];
const RUN_B = [mk("b1", "CRITICAL", "SQL injection"), mk("b2", "SUGGESTION", "Rename variable")];

const panels = () => screen.getAllByRole("group", { name: messages.panel.shortcutsLabel });
const panel = () => screen.getByRole("group", { name: messages.panel.shortcutsLabel });
/** Click a non-interactive spot of a panel: focus lands inside it, no finding is picked. */
const focusPanel = (user: ReturnType<typeof userEvent.setup>, panelEl: HTMLElement) =>
  user.click(within(panelEl).getByText(messages.panel.hideLowConfidence));

describe("FindingsPanel — keyboard shortcuts", () => {
  it("j/k pick a finding and a/d act on it, in the focused panel only", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <FindingsPanel findings={RUN_A} prId="pr1" />
        <FindingsPanel findings={RUN_B} prId="pr1" />
      </>,
    );
    const [panelA, panelB] = panels() as [HTMLElement, HTMLElement];

    // Nothing is picked yet, so "a" does nothing.
    await focusPanel(user, panelA);
    await user.keyboard("a");
    expect(actions()).toEqual([]);

    // j → a1, j → a2, k → back to a1; "a" accepts exactly that finding.
    await user.keyboard("jjka");
    await waitFor(() => expect(actions()).toEqual(["accept a1"]));

    // Both panels now have a picked finding; one "d" in panel B dismisses one finding, B's.
    await focusPanel(user, panelB);
    await user.keyboard("jd");
    await waitFor(() => expect(actions()).toEqual(["accept a1", "dismiss b1"]));
  });

  it("clicking a card picks it", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FindingsPanel findings={RUN_A} prId="pr1" />);

    await user.click(screen.getByText("Missing validation"));
    await user.keyboard("d");

    await waitFor(() => expect(actions()).toEqual(["dismiss a2"]));
  });

  it("ignores modifier shortcuts, typing in a field and key presses while a dialog is open", async () => {
    const user = userEvent.setup();
    const ui = (dialogOpen: boolean) => (
      <>
        <input aria-label="Notes" />
        <FindingsPanel findings={RUN_A} prId="pr1" />
        {dialogOpen && <div role="dialog" aria-label="Run trace" />}
      </>
    );
    const { rerender } = renderWithProviders(ui(false));
    await focusPanel(user, panel());
    await user.keyboard("j");

    // Cmd+A (select all), Ctrl+D, Alt+A are browser/OS shortcuts, not accept/dismiss.
    await user.keyboard("{Meta>}a{/Meta}{Control>}d{/Control}{Alt>}a{/Alt}");
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "jkad");
    expect(actions()).toEqual([]);

    rerender(ui(true));
    await focusPanel(user, panel());
    await user.keyboard("a");
    expect(actions()).toEqual([]);

    rerender(ui(false));
    await user.keyboard("a");
    await waitFor(() => expect(actions()).toEqual(["accept a1"]));
  });

  it("the g a chord goes to Agents without accepting the picked finding", async () => {
    const user = userEvent.setup();
    // The app's global shortcuts (g-chords) listen on window, as AppShell mounts them.
    renderHook(() => useGlobalShortcuts({ onOpenPalette: () => {}, onOpenHelp: () => {} }));
    renderWithProviders(<FindingsPanel findings={RUN_A} prId="pr1" />);
    await focusPanel(user, panel());
    await user.keyboard("j");

    await user.keyboard("ga");

    expect(push).toHaveBeenCalledWith("/agents");
    expect(actions()).toEqual([]);
  });
});
