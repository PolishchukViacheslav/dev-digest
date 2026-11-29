import React from "react";

/** Surface container. With `onClick` it renders as a <button> (keyboard and screen readers can use it);
 *  `hover` highlights it on pointer hover, and only applies to a clickable card. */
export function Card({
  children,
  pad = true,
  style,
  hover,
  onClick,
}: {
  children?: React.ReactNode;
  pad?: boolean;
  style?: React.CSSProperties;
  hover?: boolean;
  onClick?: () => void;
}) {
  const [h, setH] = React.useState(false);
  const base: React.CSSProperties = {
    background: h ? "var(--bg-hover)" : "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: pad ? "var(--card-pad)" : 0,
    transition: "background .12s, border-color .12s",
  };
  if (!onClick) return <div style={{ ...base, ...style }}>{children}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => hover && setH(true)}
      onMouseLeave={() => hover && setH(false)}
      style={{
        ...base,
        display: "block",
        width: "100%",
        textAlign: "left",
        color: "inherit",
        font: "inherit",
        cursor: "pointer",
        ...style,
      }}
    >
      {children}
    </button>
  );
}
