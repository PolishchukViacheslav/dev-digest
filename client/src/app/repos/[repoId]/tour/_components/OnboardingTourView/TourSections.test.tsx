import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OnboardingSection, OnboardingTour } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";

const parse = vi.fn();
vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    parse: (...a: unknown[]) => parse(...a),
    render: vi.fn(async () => ({ svg: '<svg data-testid="diagram-svg"></svg>' })),
  },
}));

import { TourSections } from "./TourSections";

const SHA = "abc1234def5678abc1234def5678abc1234def56";
const FULL = "acme/payments-api";

const section = (kind: OnboardingSection["kind"], title: string, over: Partial<OnboardingSection> = {}) =>
  ({ kind, title, body: "", diagram: null, links: [], steps: [], tasks: [], ...over }) as OnboardingSection;

const tour = (sections: OnboardingSection[], over: Partial<OnboardingTour> = {}): OnboardingTour => ({
  sections,
  indexed_sha: SHA,
  files_indexed: 10,
  generated_at: new Date().toISOString(),
  mode: "model",
  skeleton_reason: null,
  provider: "openai",
  model: "gpt-test",
  ...over,
});

const full = (arch: Partial<OnboardingSection> = {}) =>
  tour([
    section("architecture", "Architecture overview", { body: "Hello **world**", ...arch }),
    section("critical_paths", "Critical paths", {
      links: [{ label: "Billing", path: "src/billing/charge.ts", note: "Charges the card" }],
    }),
    section("run_locally", "How to run locally", {
      steps: [{ command: "pnpm dev", cwd: "server", note: "starts the API" }],
    }),
    section("reading_path", "Guided reading path", {
      links: [{ label: "Entry", path: "src/index.ts", note: "Start here" }],
    }),
    section("first_tasks", "First tasks", {
      tasks: [{ title: "Add a retry", detail: "Wrap the call", files: ["src/billing/retry.ts"] }],
    }),
  ]);

describe("TourSections", () => {
  it("five sections in order; On this page links point at their ids; a toggle collapses with aria-expanded", async () => {
    renderWithProviders(<TourSections tour={full({ body: "x" })} fullName={FULL} />);
    const names = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.replace(/[−+]/, ""));
    expect(names).toEqual([
      "Architecture overview",
      "Critical paths",
      "How to run locally",
      "Guided reading path",
      "First tasks",
    ]);
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const hrefs = within(nav)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "#tour-architecture",
      "#tour-critical_paths",
      "#tour-run_locally",
      "#tour-reading_path",
      "#tour-first_tasks",
    ]);
    for (const h of hrefs) expect(document.getElementById((h ?? "").slice(1))).not.toBeNull();

    const toggle = screen.getByRole("button", { name: "Critical paths" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Charges the card")).not.toBeInTheDocument();
  });

  it("Open links to github.com/<full>/blob/<indexed_sha>/<path> in a new tab, named 'Open <path> on GitHub'", () => {
    renderWithProviders(<TourSections tour={full()} fullName={FULL} />);
    const open = screen.getByRole("link", { name: "Open src/billing/charge.ts on GitHub" });
    expect(open).toHaveAttribute("href", `https://github.com/${FULL}/blob/${SHA}/src/billing/charge.ts`);
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    // first-task files link the same way
    const task = screen.getByRole("link", { name: "Open src/billing/retry.ts on GitHub" });
    expect(task).toHaveAttribute("href", `https://github.com/${FULL}/blob/${SHA}/src/billing/retry.ts`);
    expect(task).toHaveAttribute("target", "_blank");
    expect(task).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("no link without an indexed SHA or a repo name", () => {
    const { unmount } = renderWithProviders(
      <TourSections tour={{ ...full(), indexed_sha: "" }} fullName={FULL} />,
    );
    expect(screen.queryAllByRole("link", { name: /on GitHub/ })).toHaveLength(0);
    unmount();
    renderWithProviders(<TourSections tour={full()} fullName={null} />);
    expect(screen.queryAllByRole("link", { name: /on GitHub/ })).toHaveLength(0);
    expect(screen.getByText("src/billing/retry.ts")).toBeInTheDocument();
  });

  it("body with raw HTML, javascript: and //host links and an image stays inert; valid diagram renders an SVG; invalid diagram shows a code block", async () => {
    const body = [
      "<script>window.__pwned = 1</script><b>raw</b>",
      "[js](javascript:alert(1)) [proto](//evil.example/x)",
      "![logo](https://evil.example/p.png)",
    ].join("\n\n");
    parse.mockResolvedValue(true);
    const { container, unmount } = renderWithProviders(
      <TourSections tour={full({ body, diagram: "graph TD; A-->B" })} fullName={FULL} />,
    );
    expect(await screen.findByTestId("diagram-svg")).toBeInTheDocument();
    expect(container.querySelector("script, b, img")).toBeNull();
    for (const a of container.querySelectorAll("#tour-architecture a")) {
      expect(a.getAttribute("href") ?? "").not.toMatch(/^(javascript:|\/\/)/i);
    }
    unmount();

    parse.mockResolvedValue(false);
    renderWithProviders(
      <TourSections tour={full({ body: "x", diagram: "graph TD; A-->" })} fullName={FULL} />,
    );
    expect(await screen.findByText("graph TD; A-->")).toBeInTheDocument();
    expect(screen.queryByTestId("diagram-svg")).not.toBeInTheDocument();
  });

  it("skeleton tour shows each empty note", () => {
    renderWithProviders(
      <TourSections tour={tour([], { mode: "skeleton", skeleton_reason: "model_failed" })} fullName={FULL} />,
    );
    expect(screen.getByText("No architecture overview is available for this tour.")).toBeInTheDocument();
    expect(screen.getByText("No critical paths are available for this tour.")).toBeInTheDocument();
    expect(
      screen.getByText("No run commands could be confirmed from the repo's scripts."),
    ).toBeInTheDocument();
    expect(screen.getByText("No guided reading path is available for this tour.")).toBeInTheDocument();
    expect(screen.getByText("No first tasks: the model request failed.")).toBeInTheDocument();
  });
});
