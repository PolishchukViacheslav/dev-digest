import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import type { DiffCommentApi } from "../comments";
import { InlineComposer } from "./InlineComposer";

const commenting = (posting: boolean, onSubmit: DiffCommentApi["onSubmit"]): DiffCommentApi => ({
  comments: [],
  canComment: true,
  showComments: true,
  posting,
  onSubmit,
});

describe("InlineComposer", () => {
  it("Cmd+Enter while the comment is posting doesn't post it again", async () => {
    const onSubmit = vi.fn(() => new Promise<unknown>(() => {})); // the post never finishes
    const user = userEvent.setup();
    const ui = (posting: boolean) => (
      <InlineComposer
        commenting={commenting(posting, onSubmit)}
        path="src/config.ts"
        line={3}
        side="RIGHT"
        onClose={() => {}}
      />
    );
    const { rerender } = renderWithProviders(ui(false));

    await user.type(screen.getByRole("textbox"), "Please extract this constant.");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // DiffTab passes posting=true while the request is in flight.
    rerender(ui(true));
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ path: "src/config.ts", line: 3, body: "Please extract this constant." }),
    );
  });
});
