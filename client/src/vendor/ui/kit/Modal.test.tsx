import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "../primitives";
import { Drawer } from "./Drawer";
import { FormField } from "./FormField";
import { Modal } from "./Modal";
import { TextInput } from "./TextInput";

describe("Modal", () => {
  it("moves focus in, keeps Tab inside, and Escape closes it; focus returns to the trigger", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const trigger = <Button>New agent</Button>;
    const { rerender } = render(trigger);
    screen.getByRole("button", { name: "New agent" }).focus();

    rerender(
      <>
        {trigger}
        <Modal title="Create agent" onClose={onClose} footer={<Button>Save</Button>}>
          <FormField label="Name">
            <TextInput value="" />
          </FormField>
        </Modal>
      </>,
    );
    expect(screen.getByRole("dialog", { name: "Create agent" })).toBeInTheDocument();
    // The first control of the body, not the header's close button.
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();

    // Tab cycles: Name → Save → Close → Name.
    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(trigger);
    expect(screen.getByRole("button", { name: "New agent" })).toHaveFocus();
  });

  it("Escape in a Modal opened from a Drawer closes only the Modal", async () => {
    const user = userEvent.setup();
    const closeDrawer = vi.fn();
    const closeModal = vi.fn();
    const ui = (modalOpen: boolean) => (
      <Drawer title="Run trace" onClose={closeDrawer}>
        <Button>Open fullscreen</Button>
        {modalOpen && (
          <Modal title="System prompt" onClose={closeModal}>
            <p>prompt text</p>
          </Modal>
        )}
      </Drawer>
    );
    const { rerender } = render(ui(false));
    expect(screen.getByRole("button", { name: "Open fullscreen" })).toHaveFocus();

    rerender(ui(true));
    expect(screen.getByRole("dialog", { name: "System prompt" })).toContainElement(
      document.activeElement as HTMLElement,
    );
    await user.keyboard("{Escape}");
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();

    rerender(ui(false));
    expect(screen.getByRole("button", { name: "Open fullscreen" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(closeDrawer).toHaveBeenCalledTimes(1);
  });
});
