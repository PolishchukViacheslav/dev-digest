import { useState } from "react";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalExpectation } from "@devdigest/shared";
import { renderWithProviders } from "@/test/utils";
import { ExpectationJsonField } from "./ExpectationJsonField";
import { formatExpectation } from "./helpers";

const initial: EvalExpectation = {
  type: "must_find",
  file: "src/a.ts",
  start_line: 3,
  end_line: 5,
  severity: null,
  category: null,
  title: null,
};

/** The field is controlled: the parent owns the text, as the case editor and the preview modal do. */
function Harness() {
  const [text, setText] = useState(() => formatExpectation(initial));
  return <ExpectationJsonField text={text} onTextChange={setText} />;
}

describe("ExpectationJsonField", () => {
  it("flags invalid JSON, names the bad field, and shows valid once the text parses", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const box = screen.getByRole("textbox", { name: /expectation/i });
    expect(screen.getByText("valid JSON")).toBeInTheDocument();

    await user.clear(box);
    await user.paste("{ nope");
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByText("The text is not valid JSON.")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");

    await user.clear(box);
    await user.paste(JSON.stringify({ ...initial, start_line: 0 }));
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByText(/start_line:/)).toBeInTheDocument();

    await user.clear(box);
    await user.paste(JSON.stringify({ ...initial, end_line: 9 }));
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
  });
});
