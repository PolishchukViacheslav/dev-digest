/* CommentThreadView — a single thread (root comment + replies) with an inline
   reply composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { CommentThread, DiffCommentApi } from "./comments";
import { s } from "./styles";
import { CommentCard } from "./CommentCard";
import { InlineComposer } from "./InlineComposer";

export function CommentThreadView({
  thread,
  commenting,
  path,
}: {
  thread: CommentThread;
  commenting: DiffCommentApi;
  path: string;
}) {
  const t = useTranslations("shell");
  const [replying, setReplying] = React.useState(false);
  // Set when the reply composer closes, so focus goes back to the Reply button.
  const refocusReply = React.useRef(false);
  // Only threads anchored to a rendered line get here (outdated ones go to OutdatedComments).
  const line = thread.line;
  return (
    <div style={s.thread}>
      {thread.comments.map((c) => (
        <CommentCard key={c.id} c={c} />
      ))}
      {commenting.canComment &&
        line != null &&
        (replying ? (
          <InlineComposer
            commenting={commenting}
            path={path}
            line={line}
            side={thread.side}
            inReplyTo={thread.rootId}
            onClose={() => {
              refocusReply.current = true;
              setReplying(false);
            }}
          />
        ) : (
          <div>
            <Button
              ref={(el) => {
                if (el && refocusReply.current) {
                  refocusReply.current = false;
                  el.focus();
                }
              }}
              kind="ghost"
              size="sm"
              icon="CornerDownRight"
              onClick={() => setReplying(true)}
            >
              {t("diffViewer.reply")}
            </Button>
          </div>
        ))}
    </div>
  );
}
