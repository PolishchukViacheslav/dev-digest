import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { PrFile } from "@devdigest/shared";
import { DiffViewer } from "@/components/DiffViewer/DiffViewer";
import { Showcase } from "@/components/Showcase/Showcase";
import { renderWithProviders } from "./utils";

const themes: ("dark" | "light")[] = ["dark", "light"];

describe("web smoke (both themes)", () => {
  // jsdom has no layout, so every box measures 0×0 and recharts' ResponsiveContainer warns that the
  // chart has no size. Give boxes the gallery's chart size instead.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 360, 160));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const theme of themes) {
    it(`component gallery renders in ${theme}`, () => {
      renderWithProviders(
        <div data-theme={theme}>
          <Showcase />
        </div>,
      );
      // a few representative components are present
      expect(screen.getAllByText("Primary").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Critical").length).toBeGreaterThan(0);
    });
  }

  it("diff viewer parses a unified patch", () => {
    const files: PrFile[] = [
      {
        path: "src/config.ts",
        additions: 2,
        deletions: 1,
        patch: "@@ -1,2 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;",
      },
    ];
    renderWithProviders(
      <div data-theme="dark">
        <DiffViewer files={files} />
      </div>,
    );
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.getByText("const c = 4;")).toBeInTheDocument();
  });
});
