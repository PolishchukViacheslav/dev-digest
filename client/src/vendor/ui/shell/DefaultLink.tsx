import type { LinkLike } from "./types";

/** Fallback Link used when no router <Link> is provided via ShellContext. */
export const DefaultLink: LinkLike = ({
  href,
  children,
  className,
  style,
  onClick,
  "aria-current": current,
}) => (
  <a href={href} className={className} style={style} onClick={onClick} aria-current={current}>
    {children}
  </a>
);
