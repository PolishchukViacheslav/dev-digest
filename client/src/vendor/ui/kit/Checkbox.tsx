import type React from "react";
import { Icon } from "../icons";

/** REAL controlled checkbox (styled): a visually hidden native checkbox drives the drawn box, so the
 *  label, Space key and screen readers work as for any checkbox. */
export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  label?: React.ReactNode;
}) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        fontSize: 14,
        color: "var(--text-secondary)",
        cursor: "pointer",
        position: "relative",
      }}
    >
      <input
        type="checkbox"
        className="dd-sr-only dd-checkbox-input"
        checked={checked}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className="dd-checkbox-box"
        style={{
          width: 16,
          height: 16,
          borderRadius: 4,
          border: "1.5px solid " + (checked ? "var(--accent)" : "var(--border-strong)"),
          background: checked ? "var(--accent)" : "transparent",
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
        }}
      >
        {checked && <Icon.Check size={11} style={{ color: "#fff" }} />}
      </span>
      {label}
    </label>
  );
}
