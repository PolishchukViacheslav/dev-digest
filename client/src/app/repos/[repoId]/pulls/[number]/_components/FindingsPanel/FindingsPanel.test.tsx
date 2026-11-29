import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, renderHook, screen, cleanup, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, Severity } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";

const { mutate, push } = vi.hoisted(() => ({ mutate: vi.fn(), push: vi.fn() }));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useFindingAction: () => ({ mutate, isPending: false }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "repo-1" }) }));

import { useGlobalShortcuts } from "@/components/app-shell/hooks/useGlobalShortcuts";
import { FindingsPanel } from "./FindingsPanel";

beforeEach(() => {
  mutate.mockClear();
  push.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FINDINGS: FindingRecord[] = [
  {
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
  },
];

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingsPanel (smoke)", () => {
  it("renders the toolbar + a finding card", () => {
    renderWithIntl(<FindingsPanel findings={FINDINGS} prId="pr1" />);
    expect(screen.getByText("Hide low confidence")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded secret")).toBeInTheDocument();
  });

  it("shows the empty state when nothing matches", () => {
    renderWithIntl(<FindingsPanel findings={[]} prId="pr1" />);
    expect(screen.getByText("No findings match")).toBeInTheDocument();
  });
});

function mk(id: string, severity: Severity, title: string, confidence = 0.9): FindingRecord {
  return { ...FINDINGS[0]!, id, severity, title, confidence };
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
const titles = () =>
  MIXED.map((f) => f.title).filter((title) => screen.queryByText(title) !== null);

describe("FindingsPanel — severity counters + filter", () => {
  it("shows a counter per severity level, none active", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);
    for (const name of ["2 Critical", "3 Warning", "1 Suggestion"]) {
      expect(pill(name)).toHaveAttribute("aria-pressed", "false");
    }
    expect(titles()).toHaveLength(6);
  });

  it("clicking a level keeps only that level's findings, without any request", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("no network expected");
    });
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("2 Critical"));

    expect(titles()).toEqual(["Hardcoded secret", "SQL injection"]);
    expect(pill("2 Critical")).toHaveAttribute("aria-pressed", "true");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("only one level is active: clicking another moves the filter", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("2 Critical"));
    fireEvent.click(pill("3 Warning"));

    expect(pill("2 Critical")).toHaveAttribute("aria-pressed", "false");
    expect(pill("3 Warning")).toHaveAttribute("aria-pressed", "true");
    expect(titles()).toEqual(["Missing input validation", "No rate limiting", "Possible race condition"]);
  });

  it("clicking the active level again clears the filter", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(pill("1 Suggestion"));
    expect(titles()).toEqual(["Extract magic number"]);

    fireEvent.click(pill("1 Suggestion"));
    expect(titles()).toHaveLength(6);
    for (const name of ["2 Critical", "3 Warning", "1 Suggestion"]) {
      expect(pill(name)).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("works together with Hide low confidence: counts and list pass both conditions", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);

    fireEvent.click(screen.getByRole("switch", { name: "Hide low confidence" }));
    expect(pill("2 Warning")).toBeInTheDocument();

    fireEvent.click(pill("2 Warning"));
    expect(titles()).toEqual(["Missing input validation", "No rate limiting"]);
  });

  it("shows 0 for a level with no findings and disables it", () => {
    renderWithIntl(<FindingsPanel findings={MIXED.filter((f) => f.severity !== "SUGGESTION")} prId="pr1" />);
    expect(pill("0 Suggestion")).toBeDisabled();
    expect(pill("2 Critical")).toBeEnabled();
  });

  it("shows the empty state when the filters leave nothing, and the active level can still be cleared", () => {
    const findings = [mk("c1", "CRITICAL", "Hardcoded secret"), mk("s-low", "SUGGESTION", "Rename var", 0.4)];
    renderWithIntl(<FindingsPanel findings={findings} prId="pr1" />);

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
    renderWithIntl(
      <>
        <FindingsPanel findings={RUN_A} prId="pr1" />
        <FindingsPanel findings={RUN_B} prId="pr1" />
      </>,
    );
    const [panelA, panelB] = panels() as [HTMLElement, HTMLElement];

    // Nothing is picked yet, so "a" does nothing.
    await focusPanel(user, panelA);
    await user.keyboard("a");
    expect(mutate).not.toHaveBeenCalled();

    // j → a1, j → a2, k → back to a1; "a" accepts exactly that finding.
    await user.keyboard("jjka");
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenLastCalledWith({ findingId: "a1", action: "accept", prId: "pr1" });

    // Both panels now have a picked finding; one "d" in panel B dismisses one finding, B's.
    await focusPanel(user, panelB);
    await user.keyboard("jd");
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate).toHaveBeenLastCalledWith({ findingId: "b1", action: "dismiss", prId: "pr1" });
  });

  it("clicking a card picks it", async () => {
    const user = userEvent.setup();
    renderWithIntl(<FindingsPanel findings={RUN_A} prId="pr1" />);

    await user.click(screen.getByText("Missing validation"));
    await user.keyboard("d");

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ findingId: "a2", action: "dismiss", prId: "pr1" });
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
    const { rerender } = renderWithIntl(ui(false));
    await focusPanel(user, panel());
    await user.keyboard("j");

    // Cmd+A (select all), Ctrl+D, Alt+A are browser/OS shortcuts, not accept/dismiss.
    await user.keyboard("{Meta>}a{/Meta}{Control>}d{/Control}{Alt>}a{/Alt}");
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "jkad");
    expect(mutate).not.toHaveBeenCalled();

    rerender(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        {ui(true)}
      </NextIntlClientProvider>,
    );
    await focusPanel(user, panel());
    await user.keyboard("a");
    expect(mutate).not.toHaveBeenCalled();

    rerender(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        {ui(false)}
      </NextIntlClientProvider>,
    );
    await user.keyboard("a");
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ findingId: "a1", action: "accept", prId: "pr1" });
  });

  it("the g a chord goes to Agents without accepting the picked finding", async () => {
    const user = userEvent.setup();
    // The app's global shortcuts (g-chords) listen on window, as AppShell mounts them.
    renderHook(() => useGlobalShortcuts({ onOpenPalette: () => {}, onOpenHelp: () => {} }));
    renderWithIntl(<FindingsPanel findings={RUN_A} prId="pr1" />);
    await focusPanel(user, panel());
    await user.keyboard("j");

    await user.keyboard("ga");

    expect(push).toHaveBeenCalledWith("/agents");
    expect(mutate).not.toHaveBeenCalled();
  });
});
