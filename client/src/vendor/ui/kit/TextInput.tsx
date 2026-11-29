import type React from "react";
import { useFieldProps } from "./fieldContext";

/** REAL controlled text input (prototype TextInput was display-only). Extra props (id, aria-*, autoComplete,
 *  onKeyDown, …) go to the <input>; inside a FormField it gets the field's label and hint. */
export function TextInput({
  value,
  onChange,
  placeholder,
  mono,
  type = "text",
  suffix,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  value: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  type?: string;
  suffix?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "size">) {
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
      }}
    >
      <input
        {...field}
        {...rest}
        type={type}
        className={mono ? "mono" : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange?.(e.target.value)}
        style={{
          flex: 1,
          fontSize: 14,
          color: "var(--text-primary)",
          background: "transparent",
          border: "none",
          // The .dd-field frame shows the focus ring.
          outline: "none",
          padding: 0,
        }}
      />
      {suffix}
    </div>
  );
}
