/* CommentCard — one review comment rendered as a Card with avatar + markdown
   body. Used by CommentThreadView and OutdatedComments. */
"use client";

import { useTranslations } from "next-intl";
import { Icon, Card, Avatar, Markdown } from "@devdigest/ui";
import type { PrReviewComment } from "@devdigest/shared";
import { s } from "./styles";

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function CommentCard({ c }: { c: PrReviewComment }) {
  const t = useTranslations("shell");
  return (
    <Card>
      <div style={s.headRow}>
        <Avatar name={c.user} size={20} />
        <span style={s.user}>{c.user}</span>
        <span style={s.time}>{formatWhen(c.created_at)}</span>
        <span style={s.spacer} />
        <a href={c.html_url} target="_blank" rel="noopener noreferrer" style={s.ghLink}>
          <Icon.ExternalLink size={12} />
          {t("diffViewer.viewOnGitHub")}
        </a>
      </div>
      <div style={s.mdBody}>
        <Markdown>{c.body}</Markdown>
      </div>
    </Card>
  );
}
