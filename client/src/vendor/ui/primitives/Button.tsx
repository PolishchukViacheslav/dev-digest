import React from "react";
import { Icon } from "../icons";
import type { ButtonLinkProps, ButtonProps } from "./tokens";

export type { ButtonProps };

type ButtonKind = "primary" | "secondary" | "tertiary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const fontSizeOf = (size: Size) => (size === "sm" ? 12.5 : size === "lg" ? 14 : 13);

/** Shared look of Button and ButtonLink. */
function buttonStyle({
  kind,
  size,
  hover,
  active,
  full,
  hasChildren,
}: {
  kind: ButtonKind;
  size: Size;
  hover: boolean;
  active?: boolean;
  full?: boolean;
  hasChildren: boolean;
}): React.CSSProperties {
  const pad = size === "sm" ? "5px 9px" : size === "lg" ? "10px 18px" : "7px 13px";
  const base: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    justifyContent: "center",
    padding: hasChildren ? pad : size === "sm" ? 6 : 8,
    fontSize: fontSizeOf(size),
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid transparent",
    whiteSpace: "nowrap",
    transition: "background .12s, border-color .12s, color .12s",
    lineHeight: 1.2,
    width: full ? "100%" : undefined,
    letterSpacing: "-0.01em",
  };
  const kinds: Record<ButtonKind, React.CSSProperties> = {
    primary: { background: "var(--accent)", color: "#fff", borderColor: "var(--accent)" },
    secondary: {
      background: "var(--bg-elevated)",
      color: "var(--text-primary)",
      borderColor: "var(--border-strong)",
    },
    tertiary: {
      background: active ? "var(--bg-hover)" : "transparent",
      color: active ? "var(--text-primary)" : "var(--text-secondary)",
      borderColor: "transparent",
    },
    ghost: { background: "transparent", color: "var(--text-secondary)", borderColor: "var(--border)" },
    danger: { background: "transparent", color: "var(--crit)", borderColor: "var(--border-strong)" },
  };
  const hoverMap: Record<ButtonKind, React.CSSProperties> = {
    primary: { background: "var(--accent-hover)", borderColor: "var(--accent-hover)" },
    secondary: { background: "var(--bg-hover)", borderColor: "var(--text-muted)" },
    tertiary: { background: "var(--bg-hover)", color: "var(--text-primary)" },
    ghost: { background: "var(--bg-hover)", color: "var(--text-primary)" },
    danger: { background: "var(--crit-bg)", borderColor: "var(--crit)" },
  };
  return { ...base, ...kinds[kind], ...(hover ? hoverMap[kind] : {}) };
}

export function Button({
  kind = "secondary",
  size = "md",
  icon,
  iconRight,
  children,
  active,
  full,
  loading,
  disabled,
  style,
  type = "button",
  ...rest
}: ButtonProps) {
  // While loading, show a spinning RefreshCw regardless of the configured icon.
  const I = loading ? Icon.RefreshCw : icon ? Icon[icon] : null;
  const IR = iconRight ? Icon[iconRight] : null;
  const fs = fontSizeOf(size);
  const [h, setH] = React.useState(false);
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      style={{
        ...buttonStyle({ kind, size, hover: h, active, full, hasChildren: !!children }),
        ...(disabled || loading ? { opacity: 0.6, cursor: "not-allowed" } : {}),
        ...style,
      }}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
    >
      {I && <I size={fs + 2} style={loading ? { animation: "ddspin 1s linear infinite" } : undefined} />}
      {children}
      {IR && <IR size={fs + 2} />}
    </button>
  );
}

/** A link styled as a Button, for navigation (middle-click, open in new tab and the URL preview work).
 *  Pass `as={Link}` for client-side routing; external links need `target` and `rel` themselves. */
export function ButtonLink({
  kind = "secondary",
  size = "md",
  icon,
  iconRight,
  children,
  style,
  as: As = "a",
  ...rest
}: ButtonLinkProps) {
  const I = icon ? Icon[icon] : null;
  const IR = iconRight ? Icon[iconRight] : null;
  const fs = fontSizeOf(size);
  const [h, setH] = React.useState(false);
  return (
    <As
      {...rest}
      style={{ ...buttonStyle({ kind, size, hover: h, hasChildren: !!children }), ...style }}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
    >
      {I && <I aria-hidden="true" size={fs + 2} />}
      {children}
      {IR && <IR aria-hidden="true" size={fs + 2} />}
    </As>
  );
}
