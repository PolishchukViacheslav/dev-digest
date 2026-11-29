import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrFile } from "@/lib/types";
import { renderWithProviders } from "@/test/utils";
import { DiffViewer } from "./DiffViewer";

const file = (path: string, line: string): PrFile => ({
  path,
  additions: 1,
  deletions: 0,
  patch: `@@ -1,1 +1,2 @@\n ${path} context\n+${line}`,
});

describe("DiffViewer", () => {
  it("a collapsed file stays collapsed when the file list changes order", async () => {
    const user = userEvent.setup();
    const a = file("src/a.ts", "const a = 1;");
    const b = file("src/b.ts", "const b = 2;");
    const { rerender } = renderWithProviders(<DiffViewer files={[a, b]} />);

    await user.click(screen.getByText("src/b.ts"));
    expect(screen.queryByText("const b = 2;")).toBeNull();

    // A refetch brings a new file first.
    rerender(<DiffViewer files={[file("src/c.ts", "const c = 3;"), a, b]} />);

    expect(screen.queryByText("const b = 2;")).toBeNull();
    expect(screen.getByText("const a = 1;")).toBeInTheDocument();
    expect(screen.getByText("const c = 3;")).toBeInTheDocument();
  });
});
