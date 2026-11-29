import React from "react";

/** What a FormField tells the control inside it: the id its <label> points at, the ids of the label
 *  and the hint, and whether the field is required. */
export interface FieldContextValue {
  id: string;
  /** id of the <label>, for controls that build their name from the label plus their value. */
  labelId: string;
  describedBy?: string;
  required?: boolean;
}

export const FieldContext = React.createContext<FieldContextValue | null>(null);

/** id of the enclosing FormField's <label>, if any. */
export function useFieldLabelId(): string | undefined {
  return React.useContext(FieldContext)?.labelId;
}

/** id, aria-describedby and aria-required for a kit control: explicit props win, else the enclosing
 *  FormField's values. */
export function useFieldProps(
  id?: string,
  describedBy?: string,
): { id?: string; "aria-describedby"?: string; "aria-required"?: true } {
  const field = React.useContext(FieldContext);
  const joined = [field?.describedBy, describedBy].filter(Boolean).join(" ");
  return {
    id: id ?? field?.id,
    "aria-describedby": joined || undefined,
    "aria-required": field?.required ? true : undefined,
  };
}
