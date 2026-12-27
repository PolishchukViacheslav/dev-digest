import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { activeKeyFor } from "@/components/app-shell/helpers";
import { Sidebar } from "./Sidebar";

describe("Sidebar", () => {
  it("Agent Performance is listed in GLOBAL and active on /agent-performance with and without window parameters", () => {
    for (const url of [
      "http://x/agent-performance",
      "http://x/agent-performance?days=1",
      "http://x/agent-performance?from=2026-12-01&to=2026-12-10",
    ]) {
      const { unmount } = render(
        <Sidebar ctx={{ activeKey: activeKeyFor(new URL(url).pathname), repos: [] }} />,
      );
      const link = screen.getByRole("link", { name: "Agent Performance" });
      expect(link).toHaveAttribute("href", "/agent-performance");
      expect(link).toHaveAttribute("aria-current", "page");
      expect(link).toHaveStyle({ fontWeight: 600 });
      expect(link.querySelector("svg")).toHaveStyle({ color: "var(--accent)" });
      unmount();
    }
    render(<Sidebar ctx={{ activeKey: activeKeyFor("/memory"), repos: [] }} />);
    expect(screen.getByRole("link", { name: "Agent Performance" })).not.toHaveAttribute("aria-current");
  });
});
