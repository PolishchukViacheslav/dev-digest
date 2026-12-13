import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";
import { VerdictBanner } from "./VerdictBanner";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("VerdictBanner (smoke)", () => {
  it("shows verdict label + score + finding/blocker counts", () => {
    renderWithIntl(
      <VerdictBanner
        verdict="request_changes"
        summary="Hardcoded secret introduced."
        score={42}
        findingsCount={1}
        blockers={1}
        agentName="Security Reviewer"
      />,
    );
    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(/1 findings · 1 blockers/)).toBeInTheDocument();
  });
});

describe("VerdictBanner cost and tokens", () => {
  it("cost and tokens are hidden when unknown", () => {
    const props = {
      verdict: "approve" as const,
      summary: "Looks fine.",
      score: 90,
      findingsCount: 0,
      blockers: 0,
    };
    const { rerender } = renderWithIntl(<VerdictBanner {...props} costUsd={null} tokensIn={null} tokensOut={null} />);
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/→/)).not.toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <VerdictBanner {...props} costUsd={0.014} tokensIn={8200} tokensOut={1300} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(/^\$0\.014\d* 8\.2K→1\.3K$/)).toBeInTheDocument();
  });
});
