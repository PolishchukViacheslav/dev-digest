import type React from "react";
import { Icon } from "../icons";
import { useFieldProps } from "./fieldContext";

/** REAL controlled <select>. Extra props (id, aria-label, …) go to the <select>; inside a FormField it
 *  gets the field's label and hint. Generic over the option values, so a select of a string union
 *  (a provider, a strategy) hands back that union without a cast. */
export function SelectInput<T extends string>({
  value,
  onChange,
  options,
  mono = true,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  value: T;
  onChange?: (v: T) => void;
  options: readonly (T | { value: T; label: string })[];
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
        // The <select> only offers `options`, so its value is always one of them.
        onChange={(e) => onChange?.(e.target.value as T)}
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
