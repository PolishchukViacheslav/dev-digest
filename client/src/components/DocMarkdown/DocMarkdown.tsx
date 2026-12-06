/* DocMarkdown — renders a repository document, which is UNTRUSTED text (a contributor or a
   prompt-injected PR can write anything into a .md file). Raw HTML stays text (no rehype-raw), links
   keep only http(s)/mailto/relative targets (protocol-relative `//host` is refused too), and an image is
   shown as inert text, alt and URL, so no `<img>` ever makes the browser fetch a URL from the document.
   The one copy, shared by the Project Context page and the document picker. */
"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { docUrlTransform } from "./helpers";

export function DocMarkdown({ children }: { children: string }) {
  const t = useTranslations("projectContext");
  return (
    <div className="dd-md" style={{ lineHeight: 1.6 }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={docUrlTransform}
        components={{
          img: ({ alt, src }) => (
            <span
              className="mono"
              data-testid="doc-image-placeholder"
              style={{ color: "var(--text-secondary)" }}
            >
              [{t("doc.imageLabel")}
              {alt ? `: ${alt}` : ""}]{typeof src === "string" && src ? ` (${src})` : ""}
            </span>
          ),
          a: ({ children, href }) => (
            <a
              href={href || undefined}
              target="_blank"
              rel="noopener noreferrer nofollow"
              style={{ color: "var(--accent-text)", textDecoration: "underline" }}
            >
              {children}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
