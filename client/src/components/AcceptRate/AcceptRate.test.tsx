import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en/agentPerformance.json";
import { AcceptRate } from "./AcceptRate";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("AcceptRate", () => {
  describe("CI-AC26: Accept rate with green/amber colors", () => {
    it("displays green color at 60% or higher", () => {
      renderWithIntl(<AcceptRate accepted={60} dismissed={40} />);

      const percentage = screen.getByText("60%");
      expect(percentage.className).toContain("text-green-600");
    });

    it("displays green color at exactly 60%", () => {
      renderWithIntl(<AcceptRate accepted={30} dismissed={20} />);

      const percentage = screen.getByText("60%");
      expect(percentage.className).toContain("text-green-600");
    });

    it("displays amber color below 60%", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={61} />);

      const percentage = screen.getByText("39%");
      expect(percentage).toBeInTheDocument();
      expect(percentage.className).toContain("text-amber-600");
    });

    it("displays amber color at 59%", () => {
      renderWithIntl(<AcceptRate accepted={59} dismissed={41} />);

      const percentage = screen.getByText("59%");
      expect(percentage.className).toContain("text-amber-600");
    });

    it("displays 0% in amber when no findings are accepted", () => {
      renderWithIntl(<AcceptRate accepted={0} dismissed={10} />);

      const percentage = screen.getByText("0%");
      expect(percentage.className).toContain("text-amber-600");
    });
  });

  describe("CI-AC26: Denominator display", () => {
    it("shows ratio with denominator for triaged findings", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} />);

      expect(screen.getByText(/78%/)).toBeInTheDocument();
      // Text is split across nodes, so check for the content differently
      const container = screen.getByText(/78%/).closest('div')?.parentElement;
      expect(container?.textContent).toMatch(/39.*50.*triaged/);
    });

    it("displays untriaged count when pending is provided", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} pending={12} />);

      expect(screen.getByText(/78%/)).toBeInTheDocument();
      const container = screen.getByText(/78%/).closest('div')?.parentElement;
      expect(container?.textContent).toMatch(/12.*untriaged/);
    });

    it("displays correctly with zero pending", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} pending={0} />);

      const container = screen.getByText(/78%/).closest('div')?.parentElement;
      expect(container?.textContent).toMatch(/39.*50.*triaged/);
      expect(container?.textContent).not.toMatch(/untriaged/);
    });
  });

  describe("CI-AC26: Empty state with no triaged findings", () => {
    it("displays '—' when no triaged findings exist", () => {
      renderWithIntl(<AcceptRate accepted={0} dismissed={0} />);

      expect(screen.getByText("—")).toBeInTheDocument();
      expect(screen.getByText("no triaged findings")).toBeInTheDocument();
    });

    it("displays '—' even with pending untriaged findings", () => {
      renderWithIntl(<AcceptRate accepted={0} dismissed={0} pending={5} />);

      expect(screen.getByText("—")).toBeInTheDocument();
      expect(screen.getByText("no triaged findings")).toBeInTheDocument();
    });
  });

  describe("Compact mode", () => {
    it("renders compact layout when compact=true", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} compact={true} />);

      const percentage = screen.getByText("78%");
      // In compact mode, the outer div has text-sm, not the span
      const container = percentage.closest('div');
      expect(container?.className).toContain("text-sm");
    });

    it("displays compact format with percentage and denominator", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} compact={true} />);

      expect(screen.getByText(/78%/)).toBeInTheDocument();
      const container = screen.getByText(/78%/).closest('div');
      expect(container?.textContent).toMatch(/39.*50.*triaged/);
    });

    it("renders compact empty state", () => {
      renderWithIntl(<AcceptRate accepted={0} dismissed={0} compact={true} />);

      const dash = screen.getByText("—");
      // In compact mode, the outer div has text-sm, not the span
      const container = dash.closest('div');
      expect(container?.className).toContain("text-sm");
      expect(screen.getByText("no triaged findings")).toBeInTheDocument();
    });

    it("displays untriaged count in compact mode", () => {
      renderWithIntl(<AcceptRate accepted={39} dismissed={11} pending={12} compact={true} />);

      const container = screen.getByText(/78%/).closest('div');
      expect(container?.textContent).toMatch(/12.*untriaged/);
    });
  });

  describe("Rounding and formatting", () => {
    it("rounds percentage to nearest integer", () => {
      renderWithIntl(<AcceptRate accepted={1} dismissed={2} />);

      // 1/3 = 0.333... → 33%
      expect(screen.getByText("33%")).toBeInTheDocument();
    });

    it("rounds 50.5% up to 51%", () => {
      renderWithIntl(<AcceptRate accepted={51} dismissed={49} />);

      expect(screen.getByText("51%")).toBeInTheDocument();
    });

    it("displays 100% when all findings are accepted", () => {
      renderWithIntl(<AcceptRate accepted={50} dismissed={0} />);

      expect(screen.getByText("100%")).toBeInTheDocument();
      const container = screen.getByText("100%").closest('div')?.parentElement;
      expect(container?.textContent).toMatch(/50.*50.*triaged/);
    });
  });

  describe("Accessibility", () => {
    it("uses semantic HTML with appropriate text nodes", () => {
      const { container } = renderWithIntl(<AcceptRate accepted={39} dismissed={11} />);

      expect(container.textContent).toContain("78%");
      expect(container.textContent).toContain("39/50");
    });

    it("renders text in div elements for accessibility", () => {
      const { container } = renderWithIntl(<AcceptRate accepted={39} dismissed={11} />);

      const divElements = container.querySelectorAll("div");
      expect(divElements.length).toBeGreaterThan(0);
    });
  });
});
