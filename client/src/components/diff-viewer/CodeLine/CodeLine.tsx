/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   "+" add-comment button, any anchored comment threads, and an inline composer.
   The "+" is always in the DOM (so Tab reaches it) and shows on row hover or focus
   (.dd-hover-scope / .dd-hover-reveal in styles.css). */
"use client";

import React from "react";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import type { Line } from "../helpers";
import { s, lineRowFor, lineSignFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
}) {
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

  return (
    <div className="dd-hover-scope" style={cs.rowWrap}>
      <div style={lineRowFor(ln.kind)}>
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {target && !composing && (
            <button
              ref={addRef}
              type="button"
              className="dd-hover-reveal"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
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
      </div>

      {commenting &&
        commenting.showComments &&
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
