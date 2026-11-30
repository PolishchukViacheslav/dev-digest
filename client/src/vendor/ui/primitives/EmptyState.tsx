import type React from "react";
import { Icon, type IconName } from "../icons";
import { Button, ButtonLink } from "./Button";

/**
 * Centered "nothing here" message with an optional call to action. The action is a button
 * (`onCta`) or, when it only navigates, a link (`href`): pass the router's link component as
 * `linkAs` (Next's `<Link>`) for a client-side navigation, or leave it out for a plain `<a>`.
 */
export function EmptyState({
  icon,
  title,
  body,
  cta,
  onCta,
  href,
  linkAs,
  ctaLoading,
}: {
  icon?: IconName;
  title: string;
  body?: React.ReactNode;
  cta?: string;
  onCta?: () => void;
  /** Makes the call to action a link to this URL instead of a button. */
  href?: string;
  /** Component that renders the link (e.g. Next's `<Link>`); a plain `<a>` by default. */
  linkAs?: React.ElementType;
  ctaLoading?: boolean;
}) {
  const I = icon ? Icon[icon] : null;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: "60px 28px",
        gap: 8,
      }}
    >
      {I && (
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 10,
            display: "grid",
            placeItems: "center",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            color: "var(--text-muted)",
            marginBottom: 8,
          }}
        >
          <I size={22} />
        </div>
      )}
      <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>{title}</div>
      {body && (
        <div style={{ fontSize: 14, color: "var(--text-secondary)", maxWidth: 340, lineHeight: 1.5 }}>
          {body}
        </div>
      )}
      {cta && (
        <div style={{ marginTop: 12 }}>
          {href ? (
            <ButtonLink as={linkAs} href={href} kind="secondary" icon="Plus">
              {cta}
            </ButtonLink>
          ) : (
            <Button kind="secondary" icon="Plus" onClick={onCta} loading={ctaLoading}>
              {cta}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
