import type React from "react";
import ReactMarkdown, { defaultUrlTransform, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

const SAFE_PROTOCOLS = /^(https?:|mailto:)/i;

/**
 * Only absolute http(s)/mailto links, or relative/anchor ones, survive.
 * `defaultUrlTransform` already drops `javascript:`; this also drops `data:`,
 * `vbscript:`, `file:` and anything else unexpected.
 */
export function safeUrlTransform(url: string): string {
  const cleaned = defaultUrlTransform(url);
  if (!cleaned) return "";
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(cleaned);
  return !hasScheme || SAFE_PROTOCOLS.test(cleaned) ? cleaned : "";
}

type HastNode = NonNullable<ExtraProps["node"]>["children"][number];

/** The plain text of a rendered element (a link's visible text). */
function textOf(node: HastNode | NonNullable<ExtraProps["node"]>): string {
  if (node.type === "text") return node.value;
  return "children" in node ? node.children.map(textOf).join("") : "";
}

/**
 * SEC-03 — the host an absolute http(s) link really goes to, when its visible text doesn't already
 * show the address; null for relative/anchor/mailto links and autolinks. LLM-written text can dress
 * `https://evil.tld/?d=…` up as "GitHub Security Advisory" or as a github.com URL.
 */
export function hiddenLinkHost(href: string | undefined, text: string): string | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null; // relative or anchor: stays in the app
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const shown = text.trim();
  return shown === href || shown === url.href ? null : url.hostname;
}

/** A markdown link: opens in a new tab, shows its full address on hover, and names the host it goes
 *  to after the text when the text could hide it. */
function MarkdownLink({ href, node, children }: React.ComponentProps<"a"> & ExtraProps) {
  const host = hiddenLinkHost(href, node ? textOf(node) : "");
  return (
    <>
      <a
        href={href || undefined}
        title={href || undefined}
        target="_blank"
        rel="noopener noreferrer nofollow"
        style={{ color: "var(--accent-text)", textDecoration: "underline" }}
      >
        {children}
      </a>
      {host && (
        <span
          className="mono"
          data-testid="md-link-host"
          style={{ marginLeft: 4, fontSize: "0.85em", color: "var(--text-muted)" }}
        >
          ↗ {host}
        </span>
      )}
    </>
  );
}

/**
 * Markdown renderer (replaces prototype mdLite). Inline + GFM.
 *
 * Renders UNTRUSTED text — LLM rationale (which can be steered by prompt
 * injection in a PR diff), PR comments, repository docs. S4
 * (security hardening): an `<img>` would make the browser fetch an
 * attacker-chosen URL the moment the text is shown, and a URL can carry
 * whatever context the model was tricked into writing into it. Images are
 * therefore rendered as inert text with their URL visible, never loaded. Links stay
 * clickable but can't hide where they go (MarkdownLink).
 */
export function Markdown({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <div className="dd-md" style={{ fontSize: "inherit", lineHeight: 1.55 }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrlTransform}
        components={{
          img: ({ alt, src }) => (
            <span
              className="mono"
              data-testid="md-image-placeholder"
              style={{ color: "var(--text-secondary)" }}
            >
              [image{alt ? `: ${alt}` : ""}]{typeof src === "string" && src ? ` (${src})` : ""}
            </span>
          ),
          p: ({ children }) => <p style={{ margin: "0 0 10px" }}>{children}</p>,
          strong: ({ children }) => (
            <strong style={{ fontWeight: 650, color: "var(--text-primary)" }}>{children}</strong>
          ),
          code: ({ children }) => (
            <code
              className="mono"
              style={{
                fontSize: "0.92em",
                padding: "1px 6px",
                borderRadius: 4,
                background: "var(--bg-hover)",
                color: "var(--accent-text)",
              }}
            >
              {children}
            </code>
          ),
          a: MarkdownLink,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
