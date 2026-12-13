import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const parse = vi.fn();
vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    parse: (...a: unknown[]) => parse(...a),
    render: vi.fn(async () => ({ svg: '<svg data-testid="diagram-svg"></svg>' })),
  },
}));

import { MermaidDiagram } from "./MermaidDiagram";

describe("MermaidDiagram", () => {
  it("renders fallback only when invalid", async () => {
    parse.mockResolvedValue(true);
    const { unmount } = render(<MermaidDiagram chart="graph TD; A-->B" fallback={<p>fallback code</p>} />);
    expect(await screen.findByTestId("diagram-svg")).toBeInTheDocument();
    expect(screen.queryByText("fallback code")).not.toBeInTheDocument();
    unmount();

    parse.mockResolvedValue(false);
    const second = render(<MermaidDiagram chart="graph TD; A-->" fallback={<p>fallback code</p>} />);
    expect(await screen.findByText("fallback code")).toBeInTheDocument();
    second.unmount();

    // Not a diagram at all, no fallback given: renders nothing (unchanged for other callers).
    const third = render(<MermaidDiagram chart="just prose" />);
    await waitFor(() => expect(third.container).toBeEmptyDOMElement());
  });
});
