import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import common from "@messages/en/common.json";
import RouteError from "./error";

describe("route error boundary (error.tsx)", () => {
  it("shows the error state and retries the segment", async () => {
    const reset = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <RouteError error={new Error("Cannot read properties of undefined")} reset={reset} />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(common.errorBoundary.title);
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(reset).toHaveBeenCalledTimes(1);
  });
});
