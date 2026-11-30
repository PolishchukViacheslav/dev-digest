/* InlineComposer — shared inline comment composer (new comment or reply to a
   thread). Posts live to GitHub via the DiffCommentApi. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Textarea, Button } from "@devdigest/ui";
import type { DiffCommentApi } from "./comments";
import { s } from "./styles";

export function InlineComposer({
  commenting,
  path,
  line,
  side,
  inReplyTo,
  onClose,
}: {
  commenting: DiffCommentApi;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  inReplyTo?: number;
  onClose: () => void;
}) {
  const t = useTranslations("shell");
  const [text, setText] = React.useState("");
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  // The composer replaces the "+" / Reply button that opened it: move focus into it.
  React.useEffect(() => {
    textareaRef.current?.focus();
  }, []);
  const submit = async () => {
    const body = text.trim();
    // Cmd/Ctrl+Enter bypasses the disabled Post button: without the `posting` guard
    // each press posts another public comment on GitHub.
    if (!body || commenting.posting) return;
    try {
      await commenting.onSubmit({
        path,
        line,
        side,
        body,
        ...(inReplyTo != null ? { in_reply_to: inReplyTo } : {}),
      });
      setText("");
      onClose();
    } catch {
      /* the global mutation error toast reports it; keep the draft open */
    }
  };
  return (
    <div style={s.thread}>
      <Textarea
        ref={textareaRef}
        value={text}
        onChange={setText}
        rows={3}
        placeholder={t("diffViewer.commentPlaceholder")}
        aria-label={t("diffViewer.commentPlaceholder")}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void submit();
        }}
      />
      <div style={s.composerActions}>
        <Button
          kind="primary"
          size="sm"
          icon="MessageSquare"
          loading={commenting.posting}
          disabled={commenting.posting || !text.trim()}
          onClick={() => void submit()}
        >
          {t("diffViewer.post")}
        </Button>
        <Button kind="ghost" size="sm" onClick={onClose} disabled={commenting.posting}>
          {t("diffViewer.cancel")}
        </Button>
        <span style={s.hint}>{t("diffViewer.postedToGitHub")}</span>
      </div>
    </div>
  );
}
