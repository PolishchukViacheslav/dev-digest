import type React from "react";
import { useFieldProps } from "./fieldContext";

/** REAL controlled textarea. Extra props (id, aria-*, onKeyDown, ref, …) go to the <textarea>; inside a
 *  FormField it gets the field's label and hint. */
export function Textarea({
  value,
  onChange,
  placeholder,
  rows = 5,
  mono,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  value: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  ref?: React.Ref<HTMLTextAreaElement>;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "rows">) {
  const field = useFieldProps(id, describedBy);
  return (
    <textarea
      {...field}
      {...rest}
      className={mono ? "mono" : undefined}
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(e) => onChange?.(e.target.value)}
      // No inline `outline`: the global :focus-visible ring shows on focus.
      style={{
        width: "100%",
        resize: "vertical",
        padding: "10px 12px",
        borderRadius: 7,
        border: "1px solid var(--border-strong)",
        background: "var(--bg-elevated)",
        color: "var(--text-primary)",
        fontSize: 14,
        lineHeight: 1.55,
      }}
    />
  );
}
