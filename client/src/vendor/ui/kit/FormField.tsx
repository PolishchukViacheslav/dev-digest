import React from "react";
import { FieldContext } from "./fieldContext";

/** Label + control + hint. The label is tied to the kit control inside (TextInput, Textarea, SelectInput,
 *  SearchableSelect, Toggle) through a generated id, and the hint becomes its description. */
export function FormField({
  label,
  hint,
  required,
  children,
  right,
}: {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  required?: boolean;
  children?: React.ReactNode;
  right?: React.ReactNode;
}) {
  const id = React.useId();
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;
  const field = React.useMemo(
    () => ({ id, labelId, describedBy: hintId, required }),
    [id, labelId, hintId, required],
  );
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
        <label
          id={labelId}
          htmlFor={id}
          style={{ fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" }}
        >
          {label}
          {required && (
            <span aria-hidden="true" style={{ color: "var(--crit)", marginLeft: 4 }}>
              *
            </span>
          )}
        </label>
        {right && <div style={{ marginLeft: "auto" }}>{right}</div>}
      </div>
      <FieldContext.Provider value={field}>{children}</FieldContext.Provider>
      {hint && (
        <div id={hintId} style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8, lineHeight: 1.45 }}>
          {hint}
        </div>
      )}
    </div>
  );
}
