import { Icon } from "../icons";
import { resolveHref, type NavItemDef } from "../nav";
import { DefaultLink } from "./DefaultLink";
import type { LinkLike } from "./types";

export function NavItem({
  item,
  active,
  repoId,
  Link = DefaultLink,
}: {
  item: NavItemDef;
  active?: boolean;
  repoId?: string | null;
  Link?: LinkLike;
}) {
  const I = Icon[item.icon];
  return (
    <Link
      href={resolveHref(item.href, repoId)}
      // Inactive items get their colours and hover from the .dd-nav-item class (styles.css).
      className={active ? undefined : "dd-nav-item"}
      aria-current={active ? "page" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 14px",
        borderRadius: 6,
        fontSize: 14,
        fontWeight: active ? 600 : 500,
        cursor: "pointer",
        position: "relative",
        transition: "background .12s, color .12s",
        ...(active ? { color: "var(--text-primary)", background: "var(--bg-hover)" } : {}),
      }}
    >
      {active && (
        <span
          style={{
            position: "absolute",
            left: -8,
            top: 7,
            bottom: 7,
            width: 2.5,
            borderRadius: 2,
            background: "var(--accent)",
          }}
        />
      )}
      <I size={16} style={{ color: active ? "var(--accent)" : "inherit" }} />
      <span style={{ flex: 1 }}>{item.label}</span>
      {item.badge && (
        <span
          className="tnum"
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: "var(--text-muted)",
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            borderRadius: 99,
            padding: "0 8px",
            minWidth: 18,
            textAlign: "center",
          }}
        >
          {item.badge}
        </span>
      )}
    </Link>
  );
}
