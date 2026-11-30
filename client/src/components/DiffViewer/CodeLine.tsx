/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   "+" add-comment button, any anchored comment threads, and an inline composer.
   The "+" is always in the DOM (so the keyboard reaches it) and shows on row hover or focus
   (.dd-hover-scope / .dd-hover-reveal in styles.css). A file's "+" buttons are one Tab stop
   (FileCard picks which one gets tabIndex 0; arrow keys move between them). A line cited by a
   review finding gets a severity stripe and a right-side label when `marker` is set. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import { commentTargetFor, type CommentThread, type DiffCommentApi } from "./comments";
import type { Line } from "./helpers";
import type { LineMarker } from "./findings";
import { s, findingLabelFor, findingStripeFor, lineRowFor, lineSignFor } from "./styles";
import { CommentThreadView } from "./CommentThreadView";
import { InlineComposer } from "./InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  marker,
  addTabIndex = 0,
  onAddFocus,
  onAddKeyDown,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Set only for a line a finding cites; without it the line renders as a plain diff line. */
  marker?: LineMarker;
  /** 0 on the one "+" of the file that Tab stops at, -1 on the rest (roving focus). */
  addTabIndex?: 0 | -1;
  /** The "+" got focus: it becomes the file's Tab stop. */
  onAddFocus?: () => void;
  /** Arrow keys on the "+" move focus to another line's "+". */
  onAddKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const t = useTranslations("shell");
  const [composing, setComposing] = React.useState(false);
  const addRef = React.useRef<HTMLButtonElement>(null);
  // Set when the composer closes, so focus goes back to the "+" that opened it.
  const refocusAdd = React.useRef(false);

  React.useEffect(() => {
    if (!composing && refocusAdd.current) {
      refocusAdd.current = false;
      addRef.current?.focus();
    }
  }, [composing]);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const MarkerIcon = marker ? Icon[SEV[marker.severity].icon] : null;

  return (
    <div className="dd-hover-scope" style={s.rowWrap}>
      <div
        style={
          marker ? { ...lineRowFor(ln.kind), ...findingStripeFor(marker.severity) } : lineRowFor(ln.kind)
        }
      >
        <span className="mono tnum" style={s.lineNo}>
          {target && !composing && (
            <button
              ref={addRef}
              type="button"
              className="dd-hover-reveal"
              title={t("diffViewer.addComment")}
              aria-label={t("diffViewer.addComment")}
              tabIndex={addTabIndex}
              data-add-comment=""
              onFocus={onAddFocus}
              onKeyDown={onAddKeyDown}
              onClick={() => setComposing(true)}
              style={s.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {marker && MarkerIcon && (
          <span style={findingLabelFor(marker.severity)}>
            <MarkerIcon aria-hidden="true" size={12} />
            {marker.label}
          </span>
        )}
      </div>

      {commenting?.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => {
            refocusAdd.current = true;
            setComposing(false);
          }}
        />
      )}
    </div>
  );
}
