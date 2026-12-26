/* ReplyForm — "Reply to author": a textarea under the finding that posts a GitHub review comment on the
   finding's file and last line (RIGHT side of the diff). GitHub's refusal (no token, a line outside the
   diff) is shown right here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Textarea } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreatePrComment } from "@/lib/hooks/reviews";
import { useToast } from "@/lib/toast";
import { learnStyles, s } from "./styles";

export function ReplyForm({ f, prId, onClose }: { f: FindingRecord; prId: string; onClose: () => void }) {
  const t = useTranslations("prReview");
  const toast = useToast();
  const post = useCreatePrComment(prId);
  const [body, setBody] = React.useState("");
  const text = body.trim();

  const send = () => {
    if (!text || post.isPending) return;
    post.mutate(
      { path: f.file, line: f.end_line, side: "RIGHT", body: text },
      {
        onSuccess: () => {
          toast.success(t("finding.reply.posted"));
          onClose();
        },
      },
    );
  };

  return (
    <form
      style={s.composer}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Textarea
        aria-label={t("finding.reply.label")}
        value={body}
        onChange={setBody}
        rows={3}
        placeholder={t("finding.reply.placeholder")}
      />
      {post.isError && (
        <div role="alert" style={learnStyles.replyError}>
          {post.error instanceof ApiError ? post.error.message : t("finding.reply.error")}
        </div>
      )}
      <div style={s.composerActions}>
        <Button kind="primary" size="sm" type="submit" loading={post.isPending} disabled={!text}>
          {post.isPending ? t("finding.reply.sending") : t("finding.reply.send")}
        </Button>
        <Button kind="ghost" size="sm" onClick={onClose}>
          {t("finding.reply.cancel")}
        </Button>
      </div>
    </form>
  );
}
