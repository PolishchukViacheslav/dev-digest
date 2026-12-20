import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, fireEvent, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { FindingCard } from "./FindingCard";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return renderWithProviders(ui);
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard — keyboard", () => {
  it("the title is a button: Enter expands the card and reveals Accept/Dismiss", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} onAction={onAction} />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();

    await user.tab();
    const toggle = screen.getByRole("button", { name: "Hardcoded Stripe secret key", expanded: false });
    expect(toggle).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.tab();
    expect(screen.getByRole("button", { name: "Accept" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onAction).toHaveBeenCalledWith("accept");
  });
});

describe("FindingCard — Turn into eval case", () => {
  const open = { ...FINDING, id: "f1" };
  const cases: Array<[string, FindingRecord, boolean]> = [
    ["untriaged", open, false],
    ["accepted", { ...open, accepted_at: "2026-01-01T00:00:00Z" }, true],
    ["dismissed", { ...open, dismissed_at: "2026-01-01T00:00:00Z" }, true],
  ];
  for (const [label, f, shown] of cases) {
    it(`${shown ? "shows" : "hides"} the button for ${label} findings, after Dismiss (EP-AC1)`, () => {
      renderWithIntl(<FindingCard f={f} defaultExpanded onAction={() => {}} />);
      const btn = screen.queryByRole("button", { name: "Turn into eval case" });
      expect(!!btn).toBe(shown);
      if (btn) {
        const dismiss = screen.getByRole("button", { name: "Dismiss" });
        expect(dismiss.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });
  }
});

describe("FindingCard — status badges and eval-case tooltips", () => {
  it("shows Accepted / Dismissed badges and a tooltip per kind of eval case", () => {
    const accepted = { ...FINDING, accepted_at: "2026-01-01T00:00:00Z" };
    const dismissed = { ...FINDING, dismissed_at: "2026-01-01T00:00:00Z" };

    // Expect: a "must find" tooltip on an accepted finding, with an "Accepted" badge.
    const first = renderWithIntl(<FindingCard f={accepted} defaultExpanded onAction={() => {}} />);
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toHaveAttribute(
      "title",
      "Create a “must find” eval case from this finding",
    );
    first.unmount();

    // Expect: a "must NOT comment" tooltip on a dismissed finding, with a "Dismissed" badge.
    renderWithIntl(<FindingCard f={dismissed} defaultExpanded onAction={() => {}} />);
    expect(screen.getByText("Dismissed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toHaveAttribute(
      "title",
      "Create a “must NOT comment” eval case from this dismissal",
    );
  });
});
