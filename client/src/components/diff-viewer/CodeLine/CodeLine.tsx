/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   "+" add-comment button, any anchored comment threads, and an inline composer.
   The "+" is always in the DOM (so Tab reaches it) and shows on row hover or focus
   (.dd-hover-scope / .dd-hover-reveal in styles.css). A line cited by a review finding
   gets a severity stripe and a right-side label when `marker` is set. */
"use client";

import React from "react";
import { Icon, SEV } from "@devdigest/ui";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import type { Line } from "../helpers";
import type { LineMarker } from "../findings";
import { s, lineRowFor, lineSignFor, findingStripeFor, focusedLine } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  marker,
  highlighted,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Set only for a line a finding cites; without it the line renders as a plain diff line. */
  marker?: LineMarker;
  /** The line a deep link points at (`?line=`): tinted and marked as the current location. */
  highlighted?: boolean;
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
  const MarkerIcon = marker ? Icon[SEV[marker.severity].icon] : null;

  return (
    <div className="dd-hover-scope" style={cs.rowWrap}>
      <div
        data-new-line={ln.kind !== "del" && ln.newNo != null ? ln.newNo : undefined}
        aria-current={highlighted ? "location" : undefined}
        style={{
          ...lineRowFor(ln.kind),
          ...(marker ? findingStripeFor(marker.severity) : null),
          ...(highlighted ? focusedLine : null),
        }}
      >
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
        {marker && MarkerIcon && (
          <span style={{ ...s.findingLabel, color: SEV[marker.severity].c }}>
            <MarkerIcon aria-hidden="true" size={12} />
            {marker.label}
          </span>
        )}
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
