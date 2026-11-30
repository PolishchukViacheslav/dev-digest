/* PreviewTab — the saved skill body rendered as markdown, as the agent receives it. */
"use client";

import { useTranslations } from "next-intl";
import { Markdown } from "@devdigest/ui";
import { s } from "./styles";

export function PreviewTab({ body }: { body: string }) {
  const t = useTranslations("skills");
  return (
    <div style={s.wrap}>
      <p style={s.caption}>{t("detail.editor.preview.caption")}</p>
      <div style={s.card}>
        {body.trim() ? (
          <Markdown>{body}</Markdown>
        ) : (
          <p style={s.empty}>{t("detail.editor.preview.empty")}</p>
        )}
      </div>
    </div>
  );
}
