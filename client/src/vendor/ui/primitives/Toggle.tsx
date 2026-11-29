import type React from "react";
import { useFieldProps } from "../kit/fieldContext";

/** On/off switch. It has no visible text, so give it a name: `aria-label`, `aria-labelledby`, a
 *  `<label htmlFor>` pointing at its `id`, or put it in a FormField. */
export function Toggle({
  on,
  onChange,
  size = 18,
  id,
  "aria-describedby": describedBy,
  ...rest
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  size?: number;
} & Pick<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "id" | "disabled" | "aria-label" | "aria-labelledby" | "aria-describedby" | "title"
>) {
  const field = useFieldProps(id, describedBy);
  return (
    <button
      {...field}
      {...rest}
      type="button"
      onClick={() => onChange(!on)}
      role="switch"
      aria-checked={on}
      style={{
        width: size * 1.85,
        height: size + 4,
        borderRadius: 99,
        border: "none",
        padding: 2,
        background: on ? "var(--accent)" : "var(--border-strong)",
        transition: "background .15s",
        position: "relative",
      }}
    >
      <span
        style={{
          display: "block",
          width: size,
          height: size,
          borderRadius: 99,
          background: "#fff",
          transform: on ? `translateX(${size * 0.85}px)` : "none",
          transition: "transform .15s",
          boxShadow: "0 1px 3px rgba(0,0,0,.3)",
        }}
      />
    </button>
  );
}
