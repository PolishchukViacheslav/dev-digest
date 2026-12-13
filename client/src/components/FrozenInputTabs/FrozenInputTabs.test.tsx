import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { FrozenInputTabs } from "./FrozenInputTabs";

describe("FrozenInputTabs", () => {
  it("shows the diff, then the file and the PR text as plain text", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <FrozenInputTabs
        input={{ diff: "+const x = 1;", files: ["src/a.ts"], pr: { title: "<b>Hi</b>", description: "" } }}
      />,
    );
    expect(screen.getByText("+const x = 1;")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Files" }));
    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "PR meta" }));
    expect(screen.getByText("<b>Hi</b>")).toBeInTheDocument();
    expect(screen.getByText("No description")).toBeInTheDocument();
  });
});
