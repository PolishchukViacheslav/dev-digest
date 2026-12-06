import type React from "react";
import { Icon } from "../icons";
import { useFieldProps } from "./fieldContext";

/** REAL controlled <select>. Extra props (id, aria-label, …) go to the <select>; inside a FormField it
 *  gets the field's label and hint. */
export function SelectInput({
  value,
  onChange,
  options,
  mono = true,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  value: string;
  onChange?: (v: string) => void;
  options: (string | { value: string; label: string })[];
  mono?: boolean;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  const field = useFieldProps(id, describedBy);
  return (
    <div
      className="dd-field"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 12px",
        borderRadius: 7,
        border: "1px solid var(--border-strong)",
        background: "var(--bg-elevated)",
        position: "relative",
      }}
    >
      <select
        {...field}
        {...rest}
        className={mono ? "mono" : undefined}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        style={{
          flex: 1,
          fontSize: 14,
          color: "var(--text-primary)",
          background: "transparent",
          border: "none",
          // The .dd-field frame shows the focus ring.
          outline: "none",
          appearance: "none",
          cursor: "pointer",
        }}
      >
        {options.map((o) => {
          const v = typeof o === "string" ? o : o.value;
          const l = typeof o === "string" ? o : o.label;
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
      <Icon.ChevronsUpDown
        aria-hidden="true"
        size={14}
        style={{ color: "var(--text-muted)", pointerEvents: "none" }}
      />
    </div>
  );
}
