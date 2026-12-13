import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalExpectation } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { ExpectationJsonField } from "./ExpectationJsonField";

const initial: EvalExpectation = {
  type: "must_find",
  file: "src/a.ts",
  start_line: 3,
  end_line: 5,
  severity: null,
  category: null,
  title: null,
};

describe("ExpectationJsonField", () => {
  it("reports null on invalid JSON, names the bad field, and reports the value once valid", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<ExpectationJsonField initial={initial} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: /expectation/i });
    expect(screen.getByText("valid JSON")).toBeInTheDocument();

    await user.clear(box);
    await user.paste("{ nope");
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(null);

    await user.clear(box);
    await user.paste(JSON.stringify({ ...initial, start_line: 0 }));
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByText(/start_line:/)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(null);

    await user.clear(box);
    await user.paste(JSON.stringify({ ...initial, end_line: 9 }));
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith({ ...initial, end_line: 9 });
  });
});
