import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Toggle } from "../primitives";
import { FormField } from "./FormField";
import { SearchableSelect } from "./SearchableSelect";
import { SelectInput } from "./SelectInput";
import { Textarea } from "./Textarea";
import { TextInput } from "./TextInput";

describe("FormField", () => {
  it("names the kit control inside it with its label and describes it with its hint", () => {
    render(
      <>
        <FormField label="Repository URL" hint="e.g. https://github.com/acme/payments-api" required>
          <TextInput value="" placeholder="https://github.com/owner/repo" />
        </FormField>
        <FormField label="System prompt">
          <Textarea value="" />
        </FormField>
        <FormField label="Provider">
          <SelectInput value="openai" options={["openai", "anthropic"]} />
        </FormField>
        <FormField label="Model">
          <SearchableSelect value="gpt-4.1" options={["gpt-4.1", "gpt-4o"]} />
        </FormField>
        <FormField label="Repo intelligence">
          <Toggle on={false} onChange={() => {}} />
        </FormField>
      </>,
    );

    // The label text holds the required "*" (aria-hidden, so the accessible name below has none).
    const url = screen.getByLabelText(/Repository URL/);
    expect(url).toBe(screen.getByRole("textbox", { name: "Repository URL" }));
    expect(url).toHaveAccessibleDescription("e.g. https://github.com/acme/payments-api");
    expect(url).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("textbox", { name: "System prompt" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Provider" })).toHaveValue("openai");
    // The searchable select's button says both the field and its current value.
    expect(screen.getByRole("button", { name: "Model gpt-4.1" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("switch", { name: "Repo intelligence" })).not.toBeChecked();
  });
});
